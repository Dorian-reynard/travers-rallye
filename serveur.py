"""Sert le jeu et son classement. Aucune installation : Python suffit.

    python3 serveur.py             jeu sur cet ordinateur : http://localhost:8010
    python3 serveur.py --reseau    accessible aussi aux téléphones du même Wi-Fi
    python3 serveur.py --mot-de-passe PSEUDO    choisit un nouveau mot de passe pour un joueur

Les comptes et le classement sont enregistrés dans classement.db (base SQLite), créé au premier lancement.
"""
import argparse
import errno
import getpass
import hashlib
import hmac
import json
import math
import re
import secrets
import sqlite3
import threading
import time
import unicodedata
from contextlib import closing
from datetime import datetime
from http.cookies import CookieError, SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from posixpath import normpath
from urllib.parse import parse_qs, unquote, urlsplit

RACINE = Path(__file__).resolve().parent
BASE = RACINE / 'classement.db'
# Seuls ces éléments sont visibles depuis le navigateur : ni la base, ni le code du serveur
PUBLICS = {'', 'index.html', 'css', 'js', 'vendor', 'donnees', 'modeles'}
PSEUDO = re.compile(r"[\w][\w .'-]{0,14}[\w]")
TAILLE_MAX, TAILLE_FANTOME = 2000, 60_000  # octets acceptés dans une demande
DUREE_FANTOME = 120                     # secondes : au-delà, le parcours n'est pas gardé
DUREE_SESSION = 90 * 24 * 3600          # secondes pendant lesquelles on reste connecté
COOKIE = 'session'                      # un autre nom par serveur : les ports d'un même ordinateur partagent leurs cookies
TOUT_VOIR = False                       # vrai : les courses se revoient sans la médaille d'or (serveur des IA)
ESSAIS_MAX, ATTENTE = 8, 300            # au plus 8 essais de connexion en 5 minutes
POINTS = (25, 18, 15, 12, 10, 8, 6, 4, 2)  # classement général ; ensuite 1 point pour chaque circuit terminé

CIRCUITS = {c['id']: c for c in json.loads((RACINE / 'donnees/circuits.json').read_text('utf-8'))}
VOITURES = {v['id']: v for v in json.loads((RACINE / 'donnees/voitures.json').read_text('utf-8'))}
# Le pilote automatique : une course par circuit, montrée seulement à ceux qui ont l'or. Hors classement.
PILOTE = json.loads((RACINE / 'pilote.json').read_text('utf-8'))
RUNES = {r['id']: r for r in json.loads((RACINE / 'donnees/runes.json').read_text('utf-8'))}

SCHEMA = """
CREATE TABLE IF NOT EXISTS joueurs (
    id      INTEGER PRIMARY KEY,
    pseudo  TEXT NOT NULL UNIQUE COLLATE NOCASE,
    mot_de_passe  TEXT  -- « sel$empreinte », jamais le mot de passe ; NULL : pilote d'avant les comptes
);
-- Un jeton par appareil connecté. Seule son empreinte est gardée : lire la base ne permet pas de se connecter
CREATE TABLE IF NOT EXISTS sessions (
    jeton      TEXT PRIMARY KEY,
    joueur_id  INTEGER NOT NULL REFERENCES joueurs(id) ON DELETE CASCADE,
    expire     INTEGER NOT NULL
);
-- Un joueur garde un seul temps par circuit, le meilleur, quelle que soit la voiture
CREATE TABLE IF NOT EXISTS scores (
    id         INTEGER PRIMARY KEY,
    joueur_id  INTEGER NOT NULL REFERENCES joueurs(id) ON DELETE CASCADE,
    circuit    TEXT NOT NULL,
    voiture    TEXT NOT NULL,
    runes      TEXT NOT NULL DEFAULT '',  -- id séparés par des virgules
    temps      REAL NOT NULL CHECK (temps > 0),
    date       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (joueur_id, circuit)
);
-- Le parcours de chaque temps publié, pour que les autres courent contre lui : [[x, z, y, angle], ...], 10 par seconde
CREATE TABLE IF NOT EXISTS fantomes (
    joueur_id  INTEGER NOT NULL REFERENCES joueurs(id) ON DELETE CASCADE,
    circuit    TEXT NOT NULL,
    parcours   TEXT NOT NULL,
    PRIMARY KEY (joueur_id, circuit)
);
CREATE INDEX IF NOT EXISTS scores_par_circuit ON scores (circuit, temps);
"""


class Refus(Exception):
    """Demande incorrecte : le message est montré au joueur."""
    def __init__(self, message, code=400):
        super().__init__(message)
        self.code = code


def connexion():
    base = sqlite3.connect(BASE, timeout=5)
    base.row_factory = sqlite3.Row
    base.execute('PRAGMA foreign_keys = ON')
    return base


def copier_base(base):
    """Garde une copie du classement avant de le convertir, et renvoie son nom"""
    copie = BASE.with_name(f'{BASE.stem}-avant-{datetime.now():%Y%m%d-%H%M%S-%f}.db')
    with closing(sqlite3.connect(copie)) as sauvegarde:
        base.backup(sauvegarde)
    return copie.name


def preparer_base():
    """Crée les tables, et convertit les anciennes bases"""
    with closing(connexion()) as base:
        table = base.execute("SELECT sql FROM sqlite_master WHERE name = 'scores'").fetchone()
        if table and 'UNIQUE (joueur_id, circuit, voiture)' in table['sql']:
            copie = copier_base(base)
            base.executescript(f"""
                BEGIN;
                ALTER TABLE scores RENAME TO anciens_scores;
                DROP INDEX IF EXISTS scores_par_circuit;
                {SCHEMA}
                INSERT INTO scores (joueur_id, circuit, voiture, temps, date)
                    SELECT joueur_id, circuit, voiture, MIN(temps), date FROM anciens_scores GROUP BY joueur_id, circuit;
                DROP TABLE anciens_scores;
                COMMIT;""")
            print(f'Classement converti : un temps par pilote et par circuit (copie : {copie})')
        elif table and 'runes ' not in table['sql']:  # avant les runes, les temps étaient faits sans
            copie = copier_base(base)
            with base:
                base.execute("ALTER TABLE scores ADD COLUMN runes TEXT NOT NULL DEFAULT ''")
            print(f'Classement converti : les runes sont enregistrées avec chaque temps (copie : {copie})')
        colonnes = [c['name'] for c in base.execute('PRAGMA table_info(joueurs)')]
        if colonnes and 'mot_de_passe' not in colonnes:
            copie = copier_base(base)
            with base:
                base.execute('ALTER TABLE joueurs ADD COLUMN mot_de_passe TEXT')
            print(f'Classement converti : chaque pilote peut avoir un compte (copie : {copie})')
        base.executescript(SCHEMA)
        with base:
            base.execute('DELETE FROM sessions WHERE expire < ?', (time.time(),))


# ---------- Comptes ----------

calculs = threading.Semaphore(4)  # chiffrer un mot de passe est lent exprès : pas plus de 4 à la fois
essais, verrou_essais = {}, threading.Lock()


def chiffrer(mot_de_passe, sel=None):
    """Transforme le mot de passe en empreinte impossible à inverser. Le sel rend chaque empreinte unique."""
    sel = sel or secrets.token_hex(16)
    with calculs:
        empreinte = hashlib.scrypt(mot_de_passe.encode(), salt=bytes.fromhex(sel), n=2**14, r=8, p=5)
    return f'{sel}${empreinte.hex()}'


def compter_essai(cle):
    """Refuse de continuer après trop d'essais : deviner un mot de passe prendrait des siècles"""
    maintenant = time.monotonic()
    with verrou_essais:
        if len(essais) > 1000:
            for ancienne in [c for c, dates in essais.items() if maintenant - dates[-1] > ATTENTE]:
                del essais[ancienne]
        recents = [d for d in essais.get(cle, []) if maintenant - d < ATTENTE]
        if len(recents) >= ESSAIS_MAX:
            raise Refus('Trop d\'essais : attends quelques minutes', 429)
        essais[cle] = recents + [maintenant]


def lire_identifiants(demande):
    pseudo, mot_de_passe = demande.get('pseudo'), demande.get('motDePasse')
    if not isinstance(pseudo, str) or not isinstance(mot_de_passe, str):
        raise Refus('Demande illisible')
    pseudo = unicodedata.normalize('NFC', pseudo).strip()
    if not PSEUDO.fullmatch(pseudo):
        raise Refus('Pseudo : 2 à 16 lettres ou chiffres')
    return pseudo, verifier_longueur(mot_de_passe)


def verifier_longueur(mot_de_passe):
    if not 8 <= len(mot_de_passe) <= 128:
        raise Refus('Mot de passe : 8 caractères au minimum')
    return mot_de_passe


def inscrire(base, demande, ip):
    pseudo, mot_de_passe = lire_identifiants(demande)
    compter_essai((ip, None))
    empreinte = chiffrer(mot_de_passe)
    with base:
        nouveau = base.execute('INSERT INTO joueurs (pseudo, mot_de_passe) VALUES (?, ?) ON CONFLICT DO NOTHING',
                               (pseudo, empreinte)).rowcount
        # Un pilote d'avant les comptes récupère ses temps, mais seulement depuis l'ordinateur du serveur
        if not nouveau and ip in ('127.0.0.1', '::1'):
            nouveau = base.execute('UPDATE joueurs SET mot_de_passe = ? WHERE pseudo = ? AND mot_de_passe IS NULL',
                                   (empreinte, pseudo)).rowcount
    if not nouveau:
        raise Refus('Ce pseudo est déjà pris')
    return ouvrir_session(base, pseudo)


def connecter(base, demande, ip):
    pseudo, mot_de_passe = lire_identifiants(demande)
    cle = (ip, pseudo.lower())
    compter_essai(cle)
    joueur = base.execute('SELECT mot_de_passe FROM joueurs WHERE pseudo = ?', (pseudo,)).fetchone()
    attendu = joueur and joueur['mot_de_passe']
    if joueur and not attendu:
        raise Refus('Ce pilote n\'a pas encore de mot de passe : choisis « Créer un compte »')
    if not attendu or not hmac.compare_digest(chiffrer(mot_de_passe, attendu.split('$')[0]), attendu):
        raise Refus('Pseudo ou mot de passe incorrect')
    with verrou_essais:
        essais.pop(cle, None)
    return ouvrir_session(base, pseudo)


def ouvrir_session(base, pseudo):
    """Renvoie le joueur et le jeton que son navigateur renverra à chaque demande"""
    joueur = base.execute('SELECT id, pseudo FROM joueurs WHERE pseudo = ?', (pseudo,)).fetchone()
    jeton = secrets.token_urlsafe(32)
    with base:
        base.execute('INSERT INTO sessions VALUES (?, ?, ?)', (hacher(jeton), joueur['id'], int(time.time()) + DUREE_SESSION))
    return joueur, jeton


def hacher(jeton):
    return hashlib.sha256(jeton.encode()).hexdigest()


def trouver_joueur(base, jeton):
    return jeton and base.execute(
        """SELECT joueurs.id, pseudo FROM sessions JOIN joueurs ON joueurs.id = joueur_id
           WHERE jeton = ? AND expire > ?""", (hacher(jeton), time.time())).fetchone()


def profil(base, joueur):
    """Le joueur connecté et ses meilleurs temps, ou un pseudo vide"""
    if not joueur:
        return {'pseudo': None, 'scores': {}, 'pilotes': {}}
    scores = base.execute(
        """SELECT circuit, voiture, runes, temps,
                  EXISTS (SELECT 1 FROM fantomes f WHERE f.joueur_id = s.joueur_id AND f.circuit = s.circuit) AS fantome
           FROM scores s WHERE joueur_id = ?""", (joueur['id'],))
    scores = {s['circuit']: ligne_score(s) for s in scores}
    # Les temps du pilote automatique, pour les circuits où le joueur a l'or
    pilotes = {c: PILOTE[c]['temps'] for c, s in scores.items() if c in PILOTE and vaut_l_or(c, s['temps'])}
    return {'pseudo': joueur['pseudo'], 'scores': scores, 'pilotes': pilotes}


# ---------- Classement ----------

RANGS = """(SELECT scores.*, pseudo, RANK() OVER (PARTITION BY circuit ORDER BY temps) AS rang,
                   COUNT(*) OVER (PARTITION BY circuit) AS total
            FROM scores JOIN joueurs ON joueurs.id = joueur_id)"""


def vaut_l_or(circuit, temps):
    return circuit in CIRCUITS and temps <= CIRCUITS[circuit]['medailles']['or']


def ligne_score(ligne):
    return {c: ligne[c].split(',') if c == 'runes' else ligne[c] for c in ligne.keys() if c not in ('id', 'joueur_id')}


def classement(base, circuit, joueur, limite=10):
    """Les meilleurs temps d'un circuit, celui du joueur connecté, et le pilote juste devant lui"""
    colonnes = 'SELECT joueur_id, pseudo, voiture, runes, temps, date, rang, total FROM ' + RANGS
    scores = [ligne_score(s) for s in base.execute(colonnes + ' WHERE circuit = ? ORDER BY temps, date LIMIT ?', (circuit, limite))]
    moi = joueur and base.execute(colonnes + ' WHERE circuit = ? AND joueur_id = ?', (circuit, joueur['id'])).fetchone()
    devant = moi and base.execute(colonnes + ' WHERE circuit = ? AND temps < ? ORDER BY temps DESC, date LIMIT 1',
                                  (circuit, moi['temps'])).fetchone()
    a_revoir = meilleur_parcours(base, circuit)
    pilote = PILOTE.get(circuit) if moi and vaut_l_or(circuit, moi['temps']) else None
    return {'libre': TOUT_VOIR, 'scores': scores, 'moi': moi and ligne_score(moi), 'devant': devant and ligne_score(devant),
            'pilote': pilote and {c: pilote[c] for c in ('voiture', 'runes', 'temps')},
            'aRevoir': a_revoir and {'pseudo': a_revoir['pseudo'], 'temps': a_revoir['temps']}}


def general(base, joueur, limite=10):
    """Classement de tous les circuits réunis : chaque place rapporte des points"""
    pilotes, mes_rangs = {}, {}
    for s in base.execute('SELECT joueur_id, pseudo, circuit, rang, total FROM ' + RANGS):
        if s['circuit'] not in CIRCUITS:
            continue
        p = pilotes.setdefault(s['joueur_id'], {'pseudo': s['pseudo'], 'points': 0, 'victoires': 0, 'circuits': 0})
        p['points'] += POINTS[s['rang'] - 1] if s['rang'] <= len(POINTS) else 1
        p['victoires'] += s['rang'] == 1
        p['circuits'] += 1
        if joueur and s['joueur_id'] == joueur['id']:
            mes_rangs[s['circuit']] = {'rang': s['rang'], 'total': s['total']}
    ordre = sorted(pilotes.values(), key=lambda p: (-p['points'], -p['victoires'], p['pseudo'].lower()))
    for i, p in enumerate(ordre):
        egalite = i and (p['points'], p['victoires']) == (ordre[i - 1]['points'], ordre[i - 1]['victoires'])
        p['rang'] = ordre[i - 1]['rang'] if egalite else i + 1
    moi = pilotes.get(joueur['id']) if joueur else None
    devant = [p for p in ordre if moi and p['rang'] < moi['rang']]
    return {'pilotes': ordre[:limite], 'moi': moi, 'devant': devant[-1] if devant else None, 'mesRangs': mes_rangs}


def temps_minimum(circuit, voiture, runes):
    """Temps pour aller tout droit du départ à l'arrivée, à fond : aucun raccourci ne fait mieux"""
    points, v = CIRCUITS[circuit]['points'], VOITURES[voiture]
    if CIRCUITS[circuit].get('portails') or CIRCUITS[circuit].get('accelerateurs'):
        return 1.5  # on peut y sauter ou dépasser la ligne droite : le calcul ci-dessous ne vaut plus

    def effet(reglage):
        return math.prod(RUNES[r]['effets'].get(reglage, 1) for r in runes)
    frottement = v['frottement'] * effet('frottement')
    # 1.05 : bonus de spécialité ; 1 + 2.2 : moteur et poussée permanente du turbo
    moteur = v['acceleration'] * effet('acceleration') * 1.05 * (1 + 2.2 * effet('forceTurbo'))
    distance = math.dist(points[0], points[-1]) - 400  # marge : lignes de départ et d'arrivée décalées
    vitesse, temps, parcouru = 0, 0, 0
    while parcouru < distance:
        vitesse += (moteur - frottement * vitesse) * .05
        parcouru += vitesse * .05
        temps += .05
    return temps


def enregistrer(base, demande, joueur):
    if not joueur:
        raise Refus('Connecte-toi pour publier ton temps', 401)
    circuit, voiture, temps = (demande.get(c) for c in ('circuit', 'voiture', 'temps'))
    runes = demande.get('runes', [])
    if not isinstance(circuit, str) or circuit not in CIRCUITS or not isinstance(voiture, str) or voiture not in VOITURES:
        raise Refus('Circuit ou voiture inconnu')
    if not isinstance(runes, list) or not all(isinstance(r, str) and r in RUNES for r in runes):
        raise Refus('Rune inconnue')
    if len({RUNES[r]['emplacement'] for r in runes}) < len(runes):
        raise Refus('Une seule rune par emplacement')
    if isinstance(temps, bool) or not isinstance(temps, (int, float)) or not temps_minimum(circuit, voiture, runes) <= temps <= 3600:
        raise Refus('Temps impossible')
    temps = round(temps, 3)

    avant = base.execute(f'SELECT rang FROM {RANGS} WHERE circuit = ? AND joueur_id = ?', (circuit, joueur['id'])).fetchone()
    with base:  # tout est enregistré, ou rien en cas d'erreur
        ameliore = base.execute(
            """INSERT INTO scores (joueur_id, circuit, voiture, runes, temps) VALUES (?, ?, ?, ?, ?)
               ON CONFLICT (joueur_id, circuit)
               DO UPDATE SET temps = excluded.temps, voiture = excluded.voiture,
                             runes = excluded.runes, date = CURRENT_TIMESTAMP
               WHERE excluded.temps < scores.temps""", (joueur['id'], circuit, voiture, ','.join(runes), temps)).rowcount > 0
        if ameliore:  # l'ancien parcours ne correspond plus ; le navigateur envoie le nouveau juste après
            base.execute('DELETE FROM fantomes WHERE joueur_id = ? AND circuit = ?', (joueur['id'], circuit))
    return {'ameliore': ameliore, 'rangAvant': avant and avant['rang'], **classement(base, circuit, joueur)}


# ---------- Fantômes ----------

def enregistrer_fantome(base, demande, joueur):
    """Garde le parcours du temps publié par le joueur"""
    if not joueur:
        raise Refus('Connecte-toi pour publier ton parcours', 401)
    circuit, parcours = demande.get('circuit'), demande.get('parcours')
    if not isinstance(circuit, str) or not isinstance(parcours, list):
        raise Refus('Demande illisible')
    score = base.execute('SELECT temps FROM scores WHERE joueur_id = ? AND circuit = ?', (joueur['id'], circuit)).fetchone()
    temps = demande.get('temps')
    if not score or not isinstance(temps, (int, float)) or not abs(score['temps'] - temps) <= .001:
        raise Refus('Ce parcours ne correspond pas à ton temps publié')
    if temps > DUREE_FANTOME or abs(len(parcours) - temps * 10) > 3 or not all(map(image_valide, parcours)):
        raise Refus('Parcours invalide')
    with base:
        base.execute('INSERT OR REPLACE INTO fantomes VALUES (?, ?, ?)',
                     (joueur['id'], circuit, json.dumps(parcours, separators=(',', ':'))))
    return {'enregistre': True}


def image_valide(image):
    return isinstance(image, list) and len(image) == 4 and all(type(n) in (int, float) and abs(n) < 20000 for n in image)


def rival(base, circuit, joueur):
    """Le pilote à battre : le plus proche devant le joueur, ou le dernier s'il n'a pas encore de temps ici.
    Un temps sans parcours (publié avant les fantômes) est sauté."""
    ligne = joueur and base.execute(
        """SELECT pseudo, voiture, runes, temps, parcours
           FROM scores JOIN joueurs ON joueurs.id = scores.joueur_id
                       JOIN fantomes ON fantomes.joueur_id = scores.joueur_id AND fantomes.circuit = scores.circuit
           WHERE scores.circuit = :circuit AND scores.joueur_id != :moi
             AND temps < IFNULL((SELECT temps FROM scores WHERE circuit = :circuit AND joueur_id = :moi), 1e9)
           ORDER BY temps DESC, date LIMIT 1""", {'circuit': circuit, 'moi': joueur['id']}).fetchone()
    return {'rival': ligne and {**ligne_score(ligne), 'parcours': json.loads(ligne['parcours'])}}


def meilleur_parcours(base, circuit):
    """La course la plus rapide dont on a le parcours"""
    return base.execute(
        """SELECT pseudo, voiture, runes, temps, parcours
           FROM scores JOIN joueurs ON joueurs.id = scores.joueur_id
                       JOIN fantomes ON fantomes.joueur_id = scores.joueur_id AND fantomes.circuit = scores.circuit
           WHERE scores.circuit = ? ORDER BY temps, date LIMIT 1""", (circuit,)).fetchone()


def exiger_l_or(base, circuit, joueur):
    """Les courses à revoir montrent des raccourcis : il faut d'abord en avoir trouvé un"""
    if TOUT_VOIR:
        return
    if not joueur:
        raise Refus('Connecte-toi pour revoir cette course', 401)
    score = base.execute('SELECT temps FROM scores WHERE joueur_id = ? AND circuit = ?', (joueur['id'], circuit)).fetchone()
    if not score or not vaut_l_or(circuit, score['temps']):
        raise Refus('Il faut la médaille d\'or pour revoir cette course')


def revoir(base, circuit, joueur):
    """Le parcours du meilleur"""
    exiger_l_or(base, circuit, joueur)
    ligne = meilleur_parcours(base, circuit)
    if not ligne:
        raise Refus('Aucune course à revoir ici')
    return {**ligne_score(ligne), 'parcours': json.loads(ligne['parcours'])}


def pilote(base, circuit, joueur):
    """Le parcours du pilote automatique"""
    exiger_l_or(base, circuit, joueur)
    if circuit not in PILOTE:
        raise Refus('Le pilote automatique n\'a pas couru ici')
    return PILOTE[circuit]


class Serveur(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(RACINE), **kwargs)

    def repondre(self, code, donnees, cookie=None):
        corps = json.dumps(donnees, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(corps)))
        if cookie is not None:
            # HttpOnly : illisible en JavaScript. SameSite : jamais envoyé depuis un autre site
            duree = DUREE_SESSION if cookie else 0
            self.send_header('Set-Cookie', f'{COOKIE}={cookie}; Path=/; Max-Age={duree}; HttpOnly; SameSite=Strict')
        self.end_headers()
        self.wfile.write(corps)

    def jeton(self):
        try:
            cookie = SimpleCookie(self.headers.get('Cookie', '')).get(COOKIE)
        except CookieError:
            return None
        return cookie and cookie.value

    def api(self, action):
        """« action » reçoit la base et le joueur connecté ; elle renvoie les données, ou (données, cookie)"""
        try:
            with closing(connexion()) as base:
                resultat = action(base, trouver_joueur(base, self.jeton()))
            self.repondre(200, *(resultat if isinstance(resultat, tuple) else (resultat,)))
        except Refus as refus:
            self.repondre(refus.code, {'erreur': str(refus)})
        except sqlite3.Error as erreur:
            self.log_error('Base de données : %s', erreur)
            self.repondre(500, {'erreur': 'Classement momentanément indisponible'})

    def do_GET(self):
        adresse = urlsplit(self.path)
        if adresse.path == '/api/moi':
            return self.api(profil)
        if adresse.path == '/api/general':
            return self.api(general)
        lire = {'/api/classement': classement, '/api/fantome': rival, '/api/meilleur': revoir, '/api/pilote': pilote}.get(adresse.path)
        if lire:
            circuit = parse_qs(adresse.query).get('circuit', [''])[0]
            if circuit not in CIRCUITS:
                return self.repondre(400, {'erreur': 'Circuit inconnu'})
            return self.api(lambda base, joueur: lire(base, circuit, joueur))
        super().do_GET()

    def do_POST(self):
        # Exiger du JSON empêche un autre site d'envoyer une demande par un simple formulaire
        if self.headers.get_content_type() != 'application/json':
            self.close_connection = True
            return self.repondre(415, {'erreur': 'JSON attendu'})
        try:
            taille = int(self.headers.get('Content-Length', 0))
            chemin = urlsplit(self.path).path
            if not 0 < taille <= (TAILLE_FANTOME if chemin == '/api/fantome' else TAILLE_MAX):
                raise ValueError
            demande = json.loads(self.rfile.read(taille))
            if not isinstance(demande, dict):
                raise ValueError
        except (ValueError, RecursionError):
            self.close_connection = True
            return self.repondre(400, {'erreur': 'Demande illisible'})

        def entrer(verifier):
            def action(base, _):
                joueur, jeton = verifier(base, demande, self.client_address[0])
                return profil(base, joueur), jeton
            return action

        def deconnecter(base, _):
            with base:
                base.execute('DELETE FROM sessions WHERE jeton = ?', (hacher(self.jeton() or ''),))
            return profil(base, None), ''

        action = {
            '/api/inscription': entrer(inscrire),
            '/api/connexion': entrer(connecter),
            '/api/deconnexion': deconnecter,
            '/api/fantome': lambda base, joueur: enregistrer_fantome(base, demande, joueur),
            '/api/scores': lambda base, joueur: enregistrer(base, demande, joueur),
        }.get(chemin)
        if not action:
            return self.repondre(404, {'erreur': 'Adresse inconnue'})
        self.api(action)

    def send_head(self):
        chemin = normpath(unquote(urlsplit(self.path).path)).lstrip('/')
        if chemin.split('/')[0] not in PUBLICS:
            self.send_error(404)
            return None
        return super().send_head()

    def list_directory(self, chemin):
        self.send_error(404)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')  # une modification du code est visible au rechargement
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()


def changer_mot_de_passe(pseudo):
    """Pour un joueur qui a oublié le sien : à lancer sur l'ordinateur du serveur"""
    preparer_base()
    with closing(connexion()) as base:
        joueur = base.execute('SELECT id, pseudo FROM joueurs WHERE pseudo = ?', (pseudo,)).fetchone()
        if not joueur:
            raise SystemExit(f'Aucun joueur ne s\'appelle {pseudo}.')
        try:
            empreinte = chiffrer(verifier_longueur(getpass.getpass(f'Nouveau mot de passe de {joueur["pseudo"]} : ')))
        except Refus as refus:
            raise SystemExit(str(refus))
        with base:
            base.execute('UPDATE joueurs SET mot_de_passe = ? WHERE id = ?', (empreinte, joueur['id']))
            base.execute('DELETE FROM sessions WHERE joueur_id = ?', (joueur['id'],))
    print('Mot de passe changé.')


def principal():
    options = argparse.ArgumentParser(description='Travers : rallye de montagne')
    options.add_argument('--port', type=int, default=8010)
    options.add_argument('--reseau', action='store_true', help='accessible aux appareils du même réseau')
    options.add_argument('--mot-de-passe', metavar='PSEUDO', help='choisir un nouveau mot de passe pour ce joueur')
    options = options.parse_args()
    if options.mot_de_passe:
        return changer_mot_de_passe(options.mot_de_passe)
    adresse = '0.0.0.0' if options.reseau else '127.0.0.1'
    try:
        serveur = ThreadingHTTPServer((adresse, options.port), Serveur)
    except OSError as erreur:
        if erreur.errno != errno.EADDRINUSE:
            raise
        raise SystemExit(f"Le port {options.port} est déjà pris : le jeu tourne sans doute dans un autre terminal.\n"
                         "Arrête-le avec Ctrl+C dans ce terminal, puis relance cette commande.")
    preparer_base()
    print(f'Jeu prêt : http://localhost:{options.port}  (Ctrl+C pour arrêter)', flush=True)
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        print('\nServeur arrêté.')


if __name__ == '__main__':
    principal()

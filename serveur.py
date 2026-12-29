"""Sert le jeu et son classement. Aucune installation : Python suffit.

    python3 serveur.py             jeu sur cet ordinateur : http://localhost:8010
    python3 serveur.py --reseau    accessible aussi aux téléphones du même Wi-Fi

Le classement est enregistré dans classement.db (base SQLite), créé au premier lancement.
"""
import argparse
import errno
import json
import math
import re
import sqlite3
from contextlib import closing
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from posixpath import normpath
from urllib.parse import parse_qs, unquote, urlsplit

RACINE = Path(__file__).resolve().parent
BASE = RACINE / 'classement.db'
# Seuls ces éléments sont visibles depuis le navigateur : ni la base, ni le code du serveur
PUBLICS = {'', 'index.html', 'css', 'js', 'vendor', 'donnees', 'modeles'}
PSEUDO = re.compile(r"[\w][\w .'-]{0,14}[\w]")
TAILLE_MAX = 2000

CIRCUITS = {c['id']: c for c in json.loads((RACINE / 'donnees/circuits.json').read_text('utf-8'))}
VOITURES = {v['id']: v for v in json.loads((RACINE / 'donnees/voitures.json').read_text('utf-8'))}
PIECES = {(p['emplacement'], p['id']): p for p in json.loads((RACINE / 'donnees/pieces.json').read_text('utf-8'))}

SCHEMA = """
CREATE TABLE IF NOT EXISTS joueurs (
    id      INTEGER PRIMARY KEY,
    pseudo  TEXT NOT NULL UNIQUE COLLATE NOCASE
);
-- Un joueur garde un seul temps par circuit, le meilleur, quelle que soit la voiture
CREATE TABLE IF NOT EXISTS scores (
    id         INTEGER PRIMARY KEY,
    joueur_id  INTEGER NOT NULL REFERENCES joueurs(id) ON DELETE CASCADE,
    circuit    TEXT NOT NULL,
    voiture    TEXT NOT NULL,
    pneus      TEXT NOT NULL DEFAULT 'serie',
    chassis    TEXT NOT NULL DEFAULT 'serie',
    temps      REAL NOT NULL CHECK (temps > 0),
    date       TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (joueur_id, circuit)
);
CREATE INDEX IF NOT EXISTS scores_par_circuit ON scores (circuit, temps);
"""


class Refus(Exception):
    """Demande incorrecte : le message est montré au joueur."""


def connexion():
    base = sqlite3.connect(BASE, timeout=5)
    base.row_factory = sqlite3.Row
    base.execute('PRAGMA foreign_keys = ON')
    return base


def copier_base(base):
    """Garde une copie du classement avant de le convertir, et renvoie son nom"""
    copie = BASE.with_name(f'{BASE.stem}-avant-{datetime.now():%Y%m%d-%H%M%S}.db')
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
        # Avant les builds, les temps étaient tous faits avec des pièces de série
        elif table and 'pneus' not in table['sql']:
            copie = copier_base(base)
            base.executescript("""
                BEGIN;
                ALTER TABLE scores ADD COLUMN pneus TEXT NOT NULL DEFAULT 'serie';
                ALTER TABLE scores ADD COLUMN chassis TEXT NOT NULL DEFAULT 'serie';
                COMMIT;""")
            print(f'Classement converti : le build est enregistré avec chaque temps (copie : {copie})')
        base.executescript(SCHEMA)


def classement(base, circuit, limite=10):
    return [dict(ligne) for ligne in base.execute(
        """SELECT pseudo, voiture, pneus, chassis, temps, date
           FROM scores JOIN joueurs ON joueurs.id = joueur_id
           WHERE circuit = ? ORDER BY temps, date LIMIT ?""", (circuit, limite))]


def temps_minimum(circuit, voiture, pneus, chassis):
    """Temps pour aller tout droit du départ à l'arrivée, à fond : aucun raccourci ne fait mieux"""
    points, v = CIRCUITS[circuit]['points'], VOITURES[voiture]
    effets = [PIECES[piece]['effets'] for piece in (('pneus', pneus), ('chassis', chassis))]
    frottement = v['frottement'] * math.prod(e.get('frottement', 1) for e in effets)
    # 1.05 et 3.2 : bonus de spécialité et poussée permanente compris
    moteur = v['acceleration'] * 1.05 * 3.2 * math.prod(e.get('acceleration', 1) for e in effets)
    distance = math.dist(points[0], points[-1]) - 400  # marge : lignes de départ et d'arrivée décalées
    vitesse, temps, parcouru = 0, 0, 0
    while parcouru < distance:
        vitesse += (moteur - frottement * vitesse) * .05
        parcouru += vitesse * .05
        temps += .05
    return temps


def enregistrer(base, demande):
    if not isinstance(demande, dict):
        raise Refus('Demande illisible')
    pseudo, circuit, voiture, temps = (demande.get(c) for c in ('pseudo', 'circuit', 'voiture', 'temps'))
    pneus, chassis = (demande.get(c, 'serie') for c in ('pneus', 'chassis'))
    if not isinstance(pseudo, str) or not PSEUDO.fullmatch(pseudo.strip()):
        raise Refus('Pseudo : 2 à 16 lettres ou chiffres')
    if not isinstance(circuit, str) or circuit not in CIRCUITS or not isinstance(voiture, str) or voiture not in VOITURES:
        raise Refus('Circuit ou voiture inconnu')
    if not all(isinstance(p, str) for p in (pneus, chassis)) or ('pneus', pneus) not in PIECES or ('chassis', chassis) not in PIECES:
        raise Refus('Pièce inconnue')
    if isinstance(temps, bool) or not isinstance(temps, (int, float)) or not temps_minimum(circuit, voiture, pneus, chassis) <= temps <= 3600:
        raise Refus('Temps impossible')
    pseudo, temps = pseudo.strip(), round(temps, 3)

    with base:  # tout est enregistré, ou rien en cas d'erreur
        base.execute('INSERT INTO joueurs (pseudo) VALUES (?) ON CONFLICT DO NOTHING', (pseudo,))
        joueur = base.execute('SELECT id FROM joueurs WHERE pseudo = ?', (pseudo,)).fetchone()['id']
        ameliore = base.execute(
            """INSERT INTO scores (joueur_id, circuit, voiture, pneus, chassis, temps) VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT (joueur_id, circuit)
               DO UPDATE SET temps = excluded.temps, voiture = excluded.voiture,
                             pneus = excluded.pneus, chassis = excluded.chassis, date = CURRENT_TIMESTAMP
               WHERE excluded.temps < scores.temps""", (joueur, circuit, voiture, pneus, chassis, temps)).rowcount > 0
    rang = base.execute(
        """SELECT 1 + COUNT(*) AS rang FROM scores WHERE circuit = ?
           AND temps < (SELECT temps FROM scores WHERE circuit = ? AND joueur_id = ?)""",
        (circuit, circuit, joueur)).fetchone()['rang']
    return {'rang': rang, 'ameliore': ameliore}


class Serveur(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(RACINE), **kwargs)

    def repondre(self, code, donnees):
        corps = json.dumps(donnees, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def api(self, action):
        try:
            with closing(connexion()) as base:
                self.repondre(200, action(base))
        except Refus as refus:
            self.repondre(400, {'erreur': str(refus)})
        except sqlite3.Error as erreur:
            self.log_error('Base de données : %s', erreur)
            self.repondre(500, {'erreur': 'Classement momentanément indisponible'})

    def do_GET(self):
        adresse = urlsplit(self.path)
        if adresse.path == '/api/classement':
            circuit = parse_qs(adresse.query).get('circuit', [''])[0]
            if circuit not in CIRCUITS:
                return self.repondre(400, {'erreur': 'Circuit inconnu'})
            return self.api(lambda base: classement(base, circuit))
        super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != '/api/scores':
            return self.repondre(404, {'erreur': 'Adresse inconnue'})
        # Exiger du JSON empêche un autre site d'envoyer des scores par un simple formulaire
        if self.headers.get_content_type() != 'application/json':
            return self.repondre(415, {'erreur': 'JSON attendu'})
        try:
            taille = int(self.headers.get('Content-Length', 0))
            if not 0 < taille <= TAILLE_MAX:
                raise ValueError
            demande = json.loads(self.rfile.read(taille))
        except ValueError:
            self.close_connection = True
            return self.repondre(400, {'erreur': 'Demande illisible'})
        self.api(lambda base: enregistrer(base, demande))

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


def principal():
    options = argparse.ArgumentParser(description='Travers : rallye de montagne')
    options.add_argument('--port', type=int, default=8010)
    options.add_argument('--reseau', action='store_true', help='accessible aux appareils du même réseau')
    options = options.parse_args()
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

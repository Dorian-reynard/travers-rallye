"""Le serveur des IA : une copie du jeu où dix IA apprennent à conduire par sélection naturelle.

    python3 ia/serveur.py               les voir évoluer : http://localhost:8020/ia (tier list : /ia/stats)
    python3 ia/serveur.py --coeurs 5    évolution plus rapide, mais l'ordinateur chauffe plus

Son classement (ia/classement-ia.db) est séparé de celui des joueurs. Ctrl+C arrête tout : l'évolution reprend où elle en
était au prochain lancement. Elle utilise le moteur JavaScript de macOS, et ne marche donc que sur un Mac.
"""
import argparse
import errno
import hashlib
import json
import os
import random
import secrets
import struct
import subprocess
import sys
import threading
import time
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ICI = Path(__file__).resolve().parent
RACINE = ICI.parent
sys.path.insert(0, str(RACINE))
import serveur as jeu  # noqa: E402  (le serveur du jeu, dont celui-ci reprend tout)

MOTEUR = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc'
POPULATIONS = ICI / 'populations'
PILOTES = {p['pseudo']: p for p in json.loads((ICI / 'pilotes.json').read_text('utf-8'))}
DUREE_SEANCE = 8     # secondes d'évolution avant de passer à une autre IA
ECHELLE = 10         # 1 mètre dans Blender = 10 unités dans le jeu (voir js/circuit/monde.js)

jeu.BASE = ICI / 'classement-ia.db'
jeu.COOKIE = 'session_ia'
jeu.TOUT_VOIR = True


def ecrire(fichier, donnees):
    """Écrit à côté puis remplace : un arrêt brutal ne laisse jamais un fichier à moitié écrit"""
    provisoire = fichier.with_suffix('.tmp')
    provisoire.write_text(json.dumps(donnees, separators=(',', ':')), 'utf-8')
    os.replace(provisoire, fichier)


def lire_obstacles(circuit):
    """Les arbres et rochers du modèle 3D, comme les lit js/circuit/monde.js"""
    glb = (RACINE / f'modeles/circuits/{circuit}.glb').read_bytes()
    modele = json.loads(glb[20:20 + struct.unpack('<I', glb[12:16])[0]])
    hauts = [max(modele['accessors'][p['attributes']['POSITION']]['max'][1] for p in m['primitives']) for m in modele['meshes']]
    obstacles = []
    for objet in modele['nodes']:
        rayon = objet.get('extras', {}).get('rayon')
        if rayon:
            x, y, z = objet.get('translation', (0, 0, 0))
            haut = y + hauts[objet['mesh']] * objet.get('scale', (1, 1, 1))[1] if 'mesh' in objet else None  # None : sans sommet
            obstacles.append({'x': x * ECHELLE, 'z': z * ECHELLE, 'rayon': rayon * ECHELLE, 'sommet': haut and haut * ECHELLE})
    return obstacles


class Evolution:
    """Fait évoluer chaque IA sur chaque circuit, une séance après l'autre, sur quelques cœurs du processeur"""

    def __init__(self, coeurs):
        self.coeurs, self.verrou, self.marche = coeurs, threading.Lock(), threading.Event()
        self.marche.set()
        self.etats, self.courses, self.seances, self.en_cours = {}, {}, {}, set()
        POPULATIONS.mkdir(exist_ok=True)
        self.joueurs = self.inscrire()
        self.verifier_regles()
        for circuit in jeu.CIRCUITS:
            ecrire(POPULATIONS / f'obstacles-{circuit}.json', lire_obstacles(circuit))
            for pseudo in PILOTES:
                fichier = self.fichier(pseudo, circuit)
                if fichier.exists():
                    self.etats[pseudo, circuit] = json.loads(fichier.read_text('utf-8'))
                self.seances[pseudo, circuit] = self.etats.get((pseudo, circuit), {}).get('seances', 0)

    @staticmethod
    def fichier(pseudo, circuit):
        return POPULATIONS / f'{circuit}--{pseudo.replace(" ", "-")}.json'

    def inscrire(self):
        """Un compte par IA. Personne ne connaît leur mot de passe, tiré au hasard."""
        with closing(jeu.connexion()) as base, base:
            for pseudo in PILOTES:
                if not base.execute('SELECT 1 FROM joueurs WHERE pseudo = ?', (pseudo,)).fetchone():
                    base.execute('INSERT INTO joueurs (pseudo, mot_de_passe) VALUES (?, ?)', (pseudo, jeu.chiffrer(secrets.token_urlsafe())))
            return {j['pseudo']: dict(j) for j in base.execute('SELECT id, pseudo FROM joueurs') if j['pseudo'] in PILOTES}

    def verifier_regles(self):
        """Si la conduite, une voiture ou un circuit a changé, les anciens temps des IA ne valent plus rien.
        Elles gardent leurs cerveaux, et refont leurs temps."""
        empreinte = hashlib.sha256()
        for nom in ('js/physique.js', 'js/circuit/trace.js', 'js/circuit/relief.js', 'js/circuit/mecanismes.js', 'ia/cerveau.js',
                    'donnees/circuits.json', 'donnees/voitures.json', 'donnees/runes.json'):
            empreinte.update((RACINE / nom).read_bytes())
        temoin, regles = POPULATIONS / 'regles.txt', empreinte.hexdigest()
        if temoin.exists() and temoin.read_text() != regles:
            for fichier in POPULATIONS.glob('*--*.json'):
                ecrire(fichier, {**json.loads(fichier.read_text('utf-8')), 'generation': 0, 'meilleur': None, 'lignee': None, 'historique': [], 'builds': {}})
            with closing(jeu.connexion()) as base, base:
                for table in ('scores', 'fantomes'):
                    base.executemany(f'DELETE FROM {table} WHERE joueur_id = ?', [(j['id'],) for j in self.joueurs.values()])
            print('Les règles du jeu ont changé : les IA refont leurs temps.', flush=True)
        temoin.write_text(regles)

    def demarrer(self):
        for _ in range(self.coeurs):
            threading.Thread(target=self.travailler, daemon=True).start()

    def travailler(self):
        while True:
            self.marche.wait()
            with self.verrou:  # l'IA et le circuit qui ont le moins évolué jusqu'ici
                libres = [c for c in self.seances if c not in self.en_cours]
                choix = min(libres, key=lambda c: (self.seances[c], random.random()))
                self.en_cours.add(choix)
            try:
                self.seance(*choix)
            except Exception as erreur:  # une séance ratée ne doit pas arrêter les autres
                print(f'{choix[0]}, {choix[1]} : {erreur}', flush=True)
                time.sleep(2)
            finally:
                with self.verrou:
                    self.en_cours.discard(choix)
                    self.seances[choix] += 1

    def seance(self, pseudo, circuit):
        fichier, demande = self.fichier(pseudo, circuit), POPULATIONS / f'demande-{threading.get_ident()}.json'
        ecrire(demande, {
            'racine': str(RACINE), 'circuit': circuit, 'etat': str(fichier), 'pilote': PILOTES[pseudo], 'duree': DUREE_SEANCE,
            'obstacles': str(POPULATIONS / f'obstacles-{circuit}.json'), 'graine': secrets.randbelow(2**31),
            'modele': None if fichier.exists() else self.experience(pseudo),
        })
        try:
            # « nice » : le jeu et le reste de l'ordinateur passent avant l'évolution
            resultat = subprocess.run(['nice', '-n', '15', MOTEUR, '-m', str(ICI / 'evolution.js'), '--', str(demande)],
                                      capture_output=True, text=True, timeout=DUREE_SEANCE * 10 + 60)
        finally:
            demande.unlink(missing_ok=True)
        if resultat.returncode or not resultat.stdout.startswith('{'):
            raise RuntimeError(f'séance interrompue {(resultat.stdout + resultat.stderr)[:300]}')
        resultat = json.loads(resultat.stdout)
        etat, avant = resultat['etat'], (self.etats.get((pseudo, circuit)) or {}).get('meilleur') or {}
        etat['seances'] = self.seances[pseudo, circuit] + 1
        ecrire(fichier, etat)
        self.courses[pseudo, circuit] = resultat['courses']
        self.etats[pseudo, circuit] = etat
        if etat['meilleur']['temps'] and etat['meilleur']['temps'] != avant.get('temps'):
            self.publier(pseudo, circuit, etat['meilleur'])

    def experience(self, pseudo):
        """Le cerveau d'une course déjà réussie ailleurs : il sert de point de départ sur un nouveau circuit"""
        reussis = [e['meilleur'] for (p, _), e in list(self.etats.items()) if p == pseudo and (e.get('meilleur') or {}).get('temps')]
        return {c: v for c, v in random.choice(reussis).items() if c in ('poids', 'voiture', 'runes')} if reussis else None

    def publier(self, pseudo, circuit, meilleur):
        """Comme un joueur : le serveur vérifie le temps, et garde le parcours pour les fantômes"""
        temps = round(meilleur['temps'], 3)
        with closing(jeu.connexion()) as base:
            joueur = self.joueurs[pseudo]
            demande = {'circuit': circuit, 'voiture': meilleur['voiture'], 'runes': meilleur['runes'], 'temps': temps}
            if jeu.enregistrer(base, demande, joueur)['ameliore']:
                jeu.enregistrer_fantome(base, {'circuit': circuit, 'temps': temps, 'parcours': meilleur['parcours']}, joueur)

    # ---------- Ce que montre la page ----------

    def resume(self):
        etats = list(self.etats.items())
        meilleurs = {}
        for (pseudo, circuit), e in etats:
            temps = (e.get('meilleur') or {}).get('temps')
            if temps and temps < meilleurs.get(circuit, {'temps': 1e9})['temps']:
                meilleurs[circuit] = {'pseudo': pseudo, 'temps': temps}
        return {'marche': self.marche.is_set(), 'generations': sum(e['generation'] for _, e in etats), 'meilleurs': meilleurs}

    def circuit(self, circuit):
        lignes = []
        for pseudo, pilote in PILOTES.items():
            etat = self.etats.get((pseudo, circuit)) or {}
            meilleur = etat.get('meilleur') or {}
            lignes.append({
                'pseudo': pseudo, 'caractere': pilote['caractere'], 'population': pilote['population'],
                'generation': etat.get('generation', 0), 'historique': etat.get('historique', []),
                'extinctions': etat.get('extinctions', 0),
                'enCours': (pseudo, circuit) in self.en_cours,
                **{c: meilleur.get(c) for c in ('temps', 'progres', 'voiture', 'runes', 'parcours')}})
        return {**self.resume(), 'pilotes': sorted(lignes, key=lambda l: (l['temps'] or 1e9, -(l['progres'] or 0)))}

    @staticmethod
    def builds(etat):
        """Les comptes d'une lignée. Si elle n'a pas couru depuis que le serveur compte, on a au moins son champion."""
        meilleur = etat.get('meilleur') or {}
        champion = {f"{meilleur['voiture']}|{'+'.join(meilleur['runes'])}": [1, 1, round(meilleur['temps'], 3)]} if meilleur.get('temps') else {}
        return etat.get('builds') or champion

    def stats(self):
        """Pour chaque circuit, ce que valent les voitures, les runes et les builds.
        Une voiture ou une rune est jugée sur ses 3 meilleures lignées : une seule pourrait n'être qu'un coup de chance."""
        circuits = {c: {'voitures': {}, 'runes': {}, 'builds': {}} for c in jeu.CIRCUITS}
        for (_, circuit), etat in list(self.etats.items()):
            lignee = {'voitures': {}, 'runes': {}, 'builds': {}}
            for build, (courses, arrivees, temps) in self.builds(etat).items():
                voiture, runes = build.split('|')
                for sorte, noms in (('voitures', [voiture]), ('runes', runes.split('+')), ('builds', [build])):
                    for nom in noms:
                        compte = lignee[sorte].setdefault(nom, [0, 0, None])
                        compte[0] += courses
                        compte[1] += arrivees
                        compte[2] = min(filter(None, (compte[2], temps)), default=None)
            for sorte, comptes in lignee.items():
                for nom, (courses, arrivees, temps) in comptes.items():
                    total = circuits[circuit][sorte].setdefault(nom, {'courses': 0, 'arrivees': 0, 'temps': []})
                    total['courses'] += courses
                    total['arrivees'] += arrivees
                    if temps:
                        total['temps'] = sorted(total['temps'] + [temps])[:3]
        records = {}
        for _, etat in list(self.etats.items()):
            meilleur = etat.get('meilleur') or {}
            if meilleur.get('temps'):
                build = f"{meilleur['voiture']}|{'+'.join(meilleur['runes'])}"
                records[build] = records.get(build, 0) + 1
        return {**self.resume(), 'circuits': circuits, 'champions': records}


evolution = None


def course_de(base, circuit, pseudo):
    ligne = base.execute(
        """SELECT pseudo, voiture, runes, temps, parcours
           FROM scores s JOIN joueurs j ON j.id = s.joueur_id JOIN fantomes f ON f.joueur_id = s.joueur_id AND f.circuit = s.circuit
           WHERE s.circuit = ? AND pseudo = ?""", (circuit, pseudo)).fetchone()
    if not ligne:
        raise jeu.Refus('Cette IA n\'a pas encore atteint l\'arrivée ici')
    return {**jeu.ligne_score(ligne), 'parcours': json.loads(ligne['parcours'])}


class Serveur(jeu.Serveur):
    def do_GET(self):
        adresse = urlsplit(self.path)
        champs = {nom: valeurs[0] for nom, valeurs in parse_qs(adresse.query).items()}
        circuit, pseudo = champs.get('circuit'), champs.get('pseudo')
        if adresse.path in ('/ia', '/ia/'):
            return self.page('page.html')
        if adresse.path == '/ia/stats':
            return self.page('stats.html')
        if adresse.path == '/api/ia/stats':
            return self.repondre(200, evolution.stats())
        if circuit in jeu.CIRCUITS:
            if adresse.path == '/api/ia/circuit':
                return self.repondre(200, evolution.circuit(circuit))
            if adresse.path == '/api/ia/generation':
                return self.repondre(200, {'courses': evolution.courses.get((pseudo, circuit), [])})
            if adresse.path == '/api/meilleur' and pseudo:
                return self.api(lambda base, _: course_de(base, circuit, pseudo))
        super().do_GET()

    def do_POST(self):
        if urlsplit(self.path).path != '/api/ia/pause':
            return super().do_POST()
        self.close_connection = True
        # Seulement depuis cet ordinateur, et jamais depuis un autre site
        if self.headers.get_content_type() != 'application/json' or self.client_address[0] not in ('127.0.0.1', '::1'):
            return self.repondre(403, {'erreur': 'Seulement depuis l\'ordinateur du serveur'})
        (evolution.marche.clear if evolution.marche.is_set() else evolution.marche.set)()
        self.repondre(200, evolution.resume())

    def page(self, nom):
        corps = (ICI / nom).read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(corps)))
        self.end_headers()
        self.wfile.write(corps)

    def log_message(self, *_):  # la page se rafraîchit sans arrêt : ne pas remplir le terminal
        pass


def principal():
    global evolution
    options = argparse.ArgumentParser(description='Travers : le serveur des IA')
    options.add_argument('--port', type=int, default=8020)
    options.add_argument('--reseau', action='store_true', help='accessible aux appareils du même réseau')
    options.add_argument('--coeurs', type=int, default=3, help='cœurs du processeur utilisés par l\'évolution (3)')
    options = options.parse_args()
    if not Path(MOTEUR).exists():
        raise SystemExit('Les IA ont besoin du moteur JavaScript de macOS, introuvable sur cet ordinateur.')
    try:
        serveur = ThreadingHTTPServer(('0.0.0.0' if options.reseau else '127.0.0.1', options.port), Serveur)
    except OSError as erreur:
        if erreur.errno != errno.EADDRINUSE:
            raise
        raise SystemExit(f'Le port {options.port} est déjà pris : le serveur des IA tourne sans doute déjà.')
    jeu.preparer_base()
    evolution = Evolution(max(1, min(options.coeurs, os.cpu_count() or 1)))
    evolution.demarrer()
    print(f'Les IA évoluent : http://localhost:{options.port}/ia\nTier list : http://localhost:{options.port}/ia/stats\nLeur jeu : http://localhost:{options.port}  (Ctrl+C pour arrêter)', flush=True)
    try:
        serveur.serve_forever()
    except KeyboardInterrupt:
        print('\nServeur des IA arrêté. Elles reprendront où elles en étaient.')


if __name__ == '__main__':
    principal()

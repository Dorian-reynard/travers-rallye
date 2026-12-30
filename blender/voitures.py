"""Modélise les voitures et les exporte pour le jeu.

    blender -b --python blender/voitures.py                (toutes)
    blender -b --python blender/voitures.py -- lynx bison  (certaines)

Attention : relancer ce script écrase les .blend modifiés à la main.

Les formes reprennent celles du jeu d'origine : un profil étiré en largeur, des boîtes,
des roues à dix côtés. Les cotes sont en « unités » du jeu d'origine : x vers l'avant,
y vers la gauche, z vers le haut. La constante U les convertit en mètres.

Pièces animables, retrouvées par leur nom dans js/voiture/animation.js :
  Voiture
  ├── Caisse               roulis, tangage, suspension
  ├── Direction_AVG/AVD    braquage (axe vertical) et débattement
  │   └── Roue_AVG/AVD     rotation (axe Y de Blender)
  └── Essieu_ARG/ARD
      └── Roue_ARG/ARD
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import *

U = .085                    # taille d'une unité en mètres : change la taille de toutes les voitures
ESSIEUX = (-14, 15)
VOIE = 11                   # distance entre le milieu de la voiture et une roue

# base et toit de la cabine : (arrière, avant) ; haut : hauteur du toit ; garde : hauteur ajoutée sous la caisse
VOITURES = {
    'lynx': dict(couleur='#1f5fd0', accent='#f4f4f4', base=(-20, 9), toit=(-15, 1), haut=23, garde=0, roue=5.6),
    'fleche': dict(couleur='#d8342c', accent='#f4f4f4', base=(-17, 8), toit=(-11, -3), haut=21, garde=-1, roue=5.6),
    'chamois': dict(couleur='#2e9e5b', accent='#e9e2cf', base=(-22, 9), toit=(-21, 5), haut=25, garde=3, roue=6.8),
    'bison': dict(couleur='#e8791c', accent='#22252b', base=(-3, 11), toit=(-2, 7), haut=25, garde=2, roue=6.2),
    'coccinelle': dict(couleur='#f2c230', accent='#fff7e6', base=(-19, 10), toit=(-9, 3), haut=24, garde=0, roue=5.6),
    'eclair': dict(couleur='#8a3ffc', accent='#ffd23f', base=(-9, 10), toit=(-6, 1), haut=20, garde=-1, roue=5.6),
    'mistral': dict(couleur='#17a2a8', accent='#f4f4f4', base=(-12, 13), toit=(-7, 5), haut=23, garde=2, roue=4.6),
    'criquet': dict(couleur='#8bc53f', accent='#22252b', base=(-9, 7), toit=(-7, 1), haut=24, garde=4, roue=7.2),
}


class Voiture:
    def __init__(self, nom):
        self.nom, self.v = nom, VOITURES[nom]
        self.m = dict(
            peinture=matiere('Peinture', self.v['couleur'], .6), accent=matiere('Accent', self.v['accent'], .6),
            noir=matiere('Noir', '#17181c', .8), vitre=matiere('Vitre', '#1d3048', .4),
            jante=matiere('Jante', '#cfd3da', .6), phare=matiere('Phare', '#fff3b0', .4, 0, 1, .9),
            stop=matiere('Feu_stop', '#c81e1e', .4, 0, 1, .35), bois=matiere('Bois', '#8a6a45', .9))
        self.pieces = []

    # ---------- Formes de base ----------
    def boite(self, m, taille, centre, incline=0):
        x, y, z = centre
        ob = boite(self.m[m], [t * U for t in taille], (x * U, y * U, (z + self.v['garde']) * U), (0, incline, 0))
        self.pieces.append(ob)

    def paire(self, m, taille, centre, incline=0):
        """La même boîte à gauche et à droite"""
        for cote in (1, -1):
            self.boite(m, taille, (centre[0], cote * centre[1], centre[2]), incline)

    def prisme(self, m, profil):
        """Profil vu de côté, [(x, z, demi-largeur)], étiré sur toute la largeur"""
        g, n = self.v['garde'], len(profil)
        S = [(x * U, s * w * U, (z + g) * U) for s in (1, -1) for x, z, w in profil]
        F = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n)), tuple(range(n, 2 * n))]
        ob = objet('prisme', S, F, self.m[m])
        normales(ob)
        adoucir(ob)
        self.pieces.append(ob)

    def barre(self, m, a, b, ep):
        """Barre carrée tendue entre deux points, à gauche et à droite"""
        for cote in (1, -1):
            A, B = (Vector((x * U, cote * y * U, (z + self.v['garde']) * U)) for x, y, z in (a, b))
            ob = boite(self.m[m], ((B - A).length, ep * U, ep * U), (A + B) / 2, (B - A).to_track_quat('X', 'Z').to_euler())
            self.pieces.append(ob)

    def rond(self, m, centre, rayon, epaisseur, axe='x', cotes=8):
        """Disque épais, tourné vers l'avant (axe x) ou vers le côté (axe y)"""
        x, y, z = (c * U for c in centre)
        z, e = z + self.v['garde'] * U, epaisseur * U / 2
        a, b = ((x - e, y, z), (x + e, y, z)) if axe == 'x' else ((x, y - e, z), (x, y + e, z))
        self.pieces.append(tube(self.m[m], a, b, rayon * U, cotes))

    def ailes(self, m):
        """Un arc à cinq facettes au-dessus de chaque roue"""
        R, n = self.v['roue'], 5
        for x0 in ESSIEUX:
            for cote in (1, -1):
                S, F = [], []
                for i in range(n + 1):
                    a = math.radians(5 + 170 * i / n)
                    for r, y in ((R + 1, 8.5), (R + 1, 13.2), (R + 2.3, 12.6), (R + 2.8, 8.5)):
                        S.append(((x0 + r * math.cos(a)) * U, cote * y * U, (R + r * math.sin(a)) * U))
                for i in range(n):
                    F += [(i * 4 + j, i * 4 + (j + 1) % 4, i * 4 + 4 + (j + 1) % 4, i * 4 + 4 + j) for j in range(4)]
                F += [(0, 1, 2, 3), tuple(range(n * 4, n * 4 + 4))]
                ob = objet('aile', S, F, self.m[m])
                normales(ob)
                adoucir(ob)
                self.pieces.append(ob)

    # ---------- Parties communes ----------
    def base(self):
        v = self.v
        (b0, b1), (t0, t1), h = v['base'], v['toit'], v['haut']
        self.prisme('peinture', [(-23, 5, 9.4), (23, 5, 9.4), (24, 10, 10), (21, 13, 9.6), (8, 15, 9.4), (-21, 15, 9.4), (-23.5, 11, 10)])
        self.prisme('vitre', [(b0, 14.8, 8.6), (b1, 14.8, 8.6), (t1, h, 7), (t0, h, 7)])
        self.prisme('peinture', [(t0 - .6, h, 7.4), (t1 + .6, h, 7.4), (t1 - .4, h + 1.4, 6.6), (t0 + .4, h + 1.4, 6.6)])
        # Deux bandes sur le capot et le toit
        if self.nom != 'coccinelle':                            # son capot est bombé
            self.paire('accent', (12.5, 2.4, .5), (14.6, 3, 14.1), .153)
        self.paire('accent', (t1 - t0 - .6, 2.4, .4), ((t0 + t1) / 2, 3, h + 1.5))
        for x in (23, -23):                                     # pare-chocs
            self.boite('noir', (3.4, 20.6, 3.4), (x, 0, 6.6))
        if self.nom == 'coccinelle':
            for cote in (1, -1):
                self.rond('phare', (23.3, cote * 6.8, 11), 2.2, 2.4)
        else:
            self.paire('phare', (1.4, 4.5, 2.8), (23.4, 6.8, 10.6))
        self.paire('stop', (1.2, 4.5, 2.8), (-23.3, 7, 11.4))
        self.details()

    def details(self):
        """Ce qui donne du relief sans charger : montants, ailes, calandre, rétroviseurs"""
        (b0, b1), (t0, t1), h = self.v['base'], self.v['toit'], self.v['haut']
        self.barre('peinture', (b1, 8.5, 14.8), (t1, 6.9, h), 1.1)              # montants du pare-brise
        self.barre('peinture', (b0, 8.5, 14.8), (t0, 6.9, h), 1.3)              # montants arrière
        if b1 - b0 > 20:                                                        # montant central
            self.barre('peinture', ((b0 + b1) / 2 - 1, 8.6, 14.8), ((t0 + t1) / 2 - 1, 7, h), 1.2)
        self.ailes('noir' if self.nom in ('chamois', 'bison') else 'peinture')
        self.boite('noir', (1, 8, 2.8), (23.6, 0, 10.4))                        # calandre
        self.boite('jante', (1.2, 8, .5), (23.7, 0, 10.4))
        self.boite('jante', (.6, 6, 1.8), (-24.9, 0, 6.8))                      # plaque
        self.paire('noir', (15, 1, 1.6), (.5, 9.7, 5.4))                        # bas de caisse
        self.paire('peinture', (1.8, 2.6, 1.8), (b1 - 2.2, 9.9, 16.4))          # rétroviseurs
        self.paire('jante', (2.6, .6, .7), (-3.5, 9.8, 12.8))                   # poignées
        for cote in (1, -1):                                                    # pastille de course
            self.rond('accent', (1.8, cote * 9.7, 10.4), 2.7, .9, 'y')
        self.rond('jante', (-24.6, -7, 4.4), 1, 3)                              # échappement

    # ---------- Deux ou trois signes distinctifs par voiture ----------
    def lynx(self):
        self.boite('peinture', (5, 16, 1), (-16.5, 0, 24))      # becquet
        self.boite('noir', (5, 6, 1.6), (11, 0, 15.2), .153)    # prise d'air
        for y in (-4.5, -1.5, 1.5, 4.5):                        # rampe de phares
            self.rond('phare', (22.6, y, 14.2), 1.3, 1.4)

    def fleche(self):
        self.boite('peinture', (6, 23, 1.2), (-21, 0, 21.5))    # grand aileron
        self.paire('noir', (2, 1.2, 7), (-20.5, 7, 18))
        self.paire('noir', (6.5, .8, 3), (-21, 11.6, 21.5))
        self.boite('noir', (4, 21, 1), (24, 0, 4.6))
        self.paire('noir', (5, .8, 2.4), (-6.5, 9.7, 12.2))     # prises d'air latérales

    def chamois(self):
        self.boite('noir', (20, 13, 1), (-8, 0, 27.6))          # galerie et coffre
        self.boite('bois', (9, 9, 4), (-11, 0, 30))
        self.rond('noir', (-25, 0, 12), 5, 2.6, cotes=10)       # roue de secours
        self.rond('jante', (-26.2, 0, 12), 2.6, .8)
        self.barre('noir', (26, 6, 5), (26, 6, 14), 1.2)        # pare-buffle
        self.boite('noir', (1.2, 13, 1.2), (26, 0, 14))
        for y in (-4.5, 0, 4.5):
            self.rond('phare', (3.5, y, 28.4), 1.5, 1.4)

    def bison(self):
        self.paire('peinture', (18, 1.4, 4), (-13, 8.7, 17))    # benne
        self.boite('peinture', (1.4, 18, 4), (-21.6, 0, 17))
        self.boite('noir', (16.5, 16, .4), (-13, 0, 15.1))
        self.boite('bois', (8, 8, 5), (-14, 1.5, 17.7))
        self.barre('noir', (-5, 7.6, 15), (-5, 7.6, 27.6), 1.2) # arceau et phares
        self.boite('noir', (1.2, 16.4, 1.2), (-5, 0, 27.6))
        for y in (-4.5, 0, 4.5):
            self.rond('phare', (-4.2, y, 28.8), 1.5, 1.4)

    def coccinelle(self):
        # Capot bombé et hayon fuyant
        self.prisme('peinture', [(9, 14, 6.5), (20.5, 12.6, 6.5), (18, 15.6, 4.6), (10.5, 17, 4.6)])
        self.boite('bois', (8, 10, 3), (-3, 0, 27))             # valise et sangles
        for x in (-5, -1):
            self.boite('noir', (.8, 10.3, 3.3), (x, 0, 27))

    def eclair(self):
        self.boite('accent', (6, 25, 1.2), (-22, 0, 22.5))      # aileron
        self.paire('noir', (2, 1.2, 8), (-21.5, 6, 18.5))
        self.paire('noir', (6.5, .8, 3.4), (-22, 12.6, 22.5))
        self.boite('noir', (6, 24, 1), (24, 0, 4.6))
        self.paire('accent', (15, .8, 1), (.5, 10.3, 6.4))
        self.boite('peinture', (13, 1.2, 4.5), (-14, 0, 17))    # dérive

    def mistral(self):
        # Une jupe gonflée tout autour, et une grande hélice carénée à l'arrière
        self.prisme('noir', [(-27, -1, 13.5), (27, -1, 13.5), (28.5, 2.5, 14.5), (26, 6.5, 12.5), (-26, 6.5, 12.5), (-28.5, 2.5, 14.5)])
        self.paire('accent', (44, .8, 1.2), (0, 14, 3))
        self.rond('accent', (-22, 0, 24), 9, 4, cotes=12)
        self.rond('noir', (-22, 0, 24), 7.8, 4.4, cotes=12)
        for a in (.5, 2.07):                                    # pales
            self.boite('jante', (4.8, 14, 1.8), (-22, 0, 24), 0)
            self.pieces[-1].rotation_euler = (a, 0, 0)
        self.rond('accent', (-22, 0, 24), 1.8, 5.6)
        self.paire('peinture', (6, .8, 13), (-27, 3.6, 24))     # gouvernails

    def criquet(self):
        # Un arceau, de gros ressorts apparents, et deux antennes
        self.barre('accent', (9, 8, 14), (1, 7.4, 27), 1.3)
        self.barre('accent', (1, 7.4, 27), (-9, 7.4, 27), 1.3)
        self.barre('accent', (-9, 7.4, 27), (-20, 8, 14), 1.3)
        self.boite('accent', (1.3, 16, 1.3), (1, 0, 27))
        self.boite('accent', (1.3, 16, 1.3), (-9, 0, 27))
        for x in ESSIEUX:                                       # ressorts
            for k in range(4):
                for cote in (1, -1):
                    self.boite('phare', (3.4, 3.4, .8), (x, cote * 8.2, 3 + k * 2.2))
        self.barre('noir', (20, 4, 14), (27, 7, 25), .5)        # antennes
        for cote in (1, -1):
            self.boite('phare', (1.6, 1.6, 1.6), (27, cote * 7, 25.4))
        for y in (-4, 0, 4):
            self.rond('phare', (2, y, 28.6), 1.5, 1.4)

    # ---------- Roues ----------
    def maillage_roue(self):
        """Un pneu, une jante et trois bâtons qui rendent la rotation visible"""
        R = self.v['roue'] * U
        ep = 2.7 * U
        roue = fusionner('roue', [
            tube(self.m['noir'], (0, -ep, 0), (0, ep, 0), R, 10),
            tube(self.m['jante'], (0, ep * .5, 0), (0, ep * 1.05, 0), R * .66, 10),
            tube(self.m['noir'], (0, ep, 0), (0, ep * 1.1, 0), R * .54, 10),
            *(boite(self.m['jante'], (R * 1.12, ep * .3, R * .15), (0, ep * 1.05, 0), (0, i * math.pi / 3, 0)) for i in range(3)),
            tube(self.m['jante'], (0, ep, 0), (0, ep * 1.3, 0), R * .16, 6)])
        maillage = roue.data
        maillage.name = 'Roue'
        bpy.data.objects.remove(roue)
        return maillage

    def roues(self, racine):
        maillage, R = self.maillage_roue(), self.v['roue'] * U
        for x, bout, support in zip(ESSIEUX, ('AR', 'AV'), ('Essieu', 'Direction')):
            for s, cote in ((1, 'G'), (-1, 'D')):
                sup = vide(f'{support}_{bout}{cote}', (x * U, s * VOIE * U, R), racine)
                roue = bpy.data.objects.new(f'Roue_{bout}{cote}', maillage)
                bpy.context.scene.collection.objects.link(roue)
                roue.parent = sup
                if s < 0:
                    # Pivot intermédiaire : la roue droite est la gauche retournée,
                    # et son axe de rotation reste le même dans le jeu.
                    demi = vide(f'Retournee_{bout}{cote}', parent=sup)
                    demi.rotation_euler = (0, 0, math.pi)
                    roue.parent = demi

    def construire(self):
        self.base()
        getattr(self, self.nom)()
        racine = vide('Voiture')
        fusionner('Caisse', self.pieces, (0, 0, self.v['roue'] * U), racine)
        self.roues(racine)
        racine['rayon_roue'] = self.v['roue'] * U


def principal():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for nom in args or VOITURES:
        scene_vide()
        Voiture(nom).construire()
        enregistrer('voitures', nom)
        tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
        print(f'### {nom} : {tris} triangles')


if __name__ == '__main__':
    principal()

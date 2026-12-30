"""Construit les circuits en 3D à partir de donnees/circuits.json.

    blender -b --python blender/circuits.py               (tous)
    blender -b --python blender/circuits.py -- volcan     (certains)

Attention : relancer ce script écrase les .blend modifiés à la main.

Le jeu lit dans chaque modèle :
  - l'objet « Terrain » : le relief vient de la même formule que js/circuit/relief.js, et ce qui
    est sculpté à la main ici s'y ajoute ;
  - tout objet ayant la propriété personnalisée « rayon » (en mètres) : un obstacle.
Le tracé de la route, lui, vient de donnees/circuits.json.

Calculs en unités du jeu (x, z au sol, y en hauteur), convertis à la création :
Blender = (x / 10, -z / 10, y / 10).
"""
import json
import math
import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import *

DEMI_ROUTE = 90
CONTRASTE = 1.75                            # la piste est au moins tant de fois plus sombre, ou plus claire, que le sol
SOL_SOMBRE = .12                            # en dessous de cette clarté du sol, la piste est claire ; au-dessus, elle est sombre
STRATE = 50                                 # épaisseur d'une couche de roche, dans les falaises
COLONNES, LIGNES = 170, 150                 # mailles du terrain, comme dans le jeu d'origine
XMIN, XMAX, ZMIN, ZMAX = -1200, 4000, -1250, 3350


# ---------- Tracé et relief : mêmes formules que js/circuit/ ----------

class Trace:
    def __init__(self, c):
        self.c, P = c, c['points']
        pts = []
        for i in range(len(P) - 1):
            a, b, q, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
            t = 0.
            while t < 1:
                pts.append([.5 * (2 * b[k] + (q[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * q[k] - d[k]) * t * t
                                  + (3 * b[k] - a[k] - 3 * q[k] + d[k]) * t ** 3) for k in (0, 1)])
                t += .05
        self.nb = n = len(pts)
        xz = np.array(pts)
        i = np.arange(n)
        h = i / n * c['denivele'] + np.sin(i * .07) * 25
        for p in c.get('bosses', []):
            h = h + 26 * np.exp(-((i - p * n) / 3) ** 2)
        self.x, self.z, self.h = xz[:, 0], xz[:, 1], h

    def avancement(self, cle, i):
        for a, b in self.c.get(cle, []):
            if a * self.nb <= i <= b * self.nb:
                return (i - a * self.nb) / ((b - a) * self.nb)
        return -1

    def dans(self, cle, i): return self.avancement(cle, i) >= 0
    def murs(self, i): return self.dans('ponts', i) or self.dans('tunnels', i)

    def proche(self, px, pz):
        """Distance à la route, hauteur de la route et indice, pour des tableaux de points."""
        d2, haut, ind = np.full(px.shape, 1e18), np.zeros(px.shape), np.zeros(px.shape, int)
        for i in range(self.nb - 1):
            dx, dz = self.x[i + 1] - self.x[i], self.z[i + 1] - self.z[i]
            t = np.clip(((px - self.x[i]) * dx + (pz - self.z[i]) * dz) / (dx * dx + dz * dz or 1), 0, 1)
            e = (px - self.x[i] - dx * t) ** 2 + (pz - self.z[i] - dz * t) ** 2
            m = e < d2
            d2[m], ind[m] = e[m], i
            haut[m] = (self.h[i] + (self.h[i + 1] - self.h[i]) * t)[m]
        return np.sqrt(d2), haut, ind

    def direction(self, i):
        a, b = max(0, i - 1), min(self.nb - 1, i + 1)
        dx, dz = self.x[b] - self.x[a], self.z[b] - self.z[a]
        l = math.hypot(dx, dz) or 1
        return dx / l, dz / l

    def bord(self, i, cote, dy=0.):
        """Point à côté de la route. « i » peut être fractionnaire."""
        k = min(int(i), self.nb - 1)
        f, s = i - k, min(k + 1, self.nb - 1)
        (ax, az), (bx, bz) = self.direction(k), self.direction(s)
        ux, uz = ax + (bx - ax) * f, az + (bz - az) * f
        return (self.x[k] + (self.x[s] - self.x[k]) * f - uz * cote,
                self.h[k] + (self.h[s] - self.h[k]) * f + .5 + dy,
                self.z[k] + (self.z[s] - self.z[k]) * f + ux * cote)


def bruit(x, z):
    i, j = np.floor(x), np.floor(z)
    a, b = x - i, z - j
    def alea(i, j):
        n = np.sin(i * 127.1 + j * 311.7) * 43758.5453
        return n - np.floor(n)
    u, w = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    return (alea(i, j) * (1 - u) + alea(i + 1, j) * u) * (1 - w) + (alea(i, j + 1) * (1 - u) + alea(i + 1, j + 1) * u) * w


def fractal(x, z, octaves=5):
    s, a = 0, .5
    for _ in range(octaves):
        s = s + a * bruit(x, z)
        x, z, a = x * 2.03 + 17, z * 2.03 + 9, a * .5
    return s


def doux(x, a, b):
    """Passe de 0 à 1 entre a et b, sans cassure"""
    k = np.clip((x - a) / (b - a), 0, 1)
    return k * k * (3 - 2 * k)


def clarte(c): return float(np.dot(c, (.2126, .7152, .0722)))


class Circuit:
    def __init__(self, c):
        self.c, self.t = c, Trace(c)
        self.alea = np.random.default_rng(sum(map(ord, c['id'])))
        self.m = dict(
            sol=matiere('Sol', rugosite=.95, couleur_sommets=True), route=matiere('Route', rugosite=.95, couleur_sommets=True),
            falaise=matiere('Falaise', rugosite=.95, couleur_sommets=True),
            roche=matiere('Roche', c['couleurs'][2], .95), bois=matiere('Bois', '#6b4a33', .9), bois2=matiere('Bois_clair', '#8f6a48', .9),
            pierre=matiere('Pierre', '#75656c', .95), pierre2=matiere('Pierre_claire', '#93858a', .95),
            acier=matiere('Acier', '#565d6b', .5, .3), blanc=matiere('Blanc', '#f4f4f4', .6), rouge=matiere('Rouge', '#d8342c', .6),
            noir=matiere('Noir', '#1b1c22', .7), lampe=matiere('Lampe', '#ffe680', .5, 0, 1, 1.),
            glace=matiere('Verglas', '#5cc8f2', .1, 0, .62))
        self.groupe = vide('Circuit')

    def poser(self, nom, maillage, x, y, z, angle=0., echelle=1., rayon=None, incline=0.):
        ob = bpy.data.objects.new(nom, maillage)
        ob.location = (x / 10, -z / 10, y / 10)
        ob.rotation_euler = (0, incline, angle)
        ob.scale = echelle if isinstance(echelle, (tuple, list)) else (echelle,) * 3
        if rayon:
            ob['rayon'] = rayon / 10
        ob.parent = self.groupe
        bpy.context.scene.collection.objects.link(ob)
        return ob

    def surface(self, nom, S, F, mats, ids=None, lisse=35):
        """Objet fixe donné en unités du jeu"""
        return objet(nom, [(x / 10, -z / 10, y / 10) for x, y, z in S], F, mats, ids, lisse, self.groupe)

    # ---------- Terrain ----------
    def relief(self, X, Z):
        """Hauteur du sol. Le point de route le plus proche change d'un coup entre deux portions :
        la hauteur saute avec lui, et c'est ce qui crée les falaises (et les raccourcis)."""
        t = self.t
        d, hr, ind = t.proche(X, Z)
        av = np.array([t.avancement('ponts', i) for i in range(t.nb)])[ind]
        ravin = np.where(av < 0, 0, 220 * np.minimum(1, np.sin(np.pi * np.maximum(av, 0)) * 2.5) * np.maximum(0, 1 - np.maximum(0, d - 200) / 200))
        k = np.clip((d - 130) / 450, 0, 1)
        q = {'hauteur': 1000, 'creux': 0, 'mer': -1e9, **self.c.get('relief', {})}      # expliqués dans relief.js
        montagne = hr + (fractal(X * .0022, Z * .0022) - .4) * q['hauteur'] - q['creux'] + fractal(X * .014, Z * .014) * 40
        return np.maximum(q['mer'], hr - 7 + (montagne - hr + 7) * k - ravin), d, hr

    def terrain(self):
        X, Z = np.meshgrid(np.linspace(XMIN, XMAX, COLONNES + 1), np.linspace(ZMIN, ZMAX, LIGNES + 1))
        H, d, hr = self.relief(X, Z)
        n, m = H.shape
        S = np.stack([X / 10, -Z / 10, H / 10], -1).reshape(-1, 3)
        q = np.arange(n * m).reshape(n, m)
        a, b, c, e = q[:-1, :-1], q[:-1, 1:], q[1:, 1:], q[1:, :-1]
        t1, t2 = np.stack([a, e, b], -1), np.stack([b, e, c], -1)
        F = np.concatenate([t1.reshape(-1, 3), t2.reshape(-1, 3)])
        pente = np.hypot(*np.gradient(H, Z[:, 0], X[0]))
        C, N = self.couleurs_terrain(S, F, hr.ravel(), d.ravel(), pente.ravel())
        self.maillage_rapide('Terrain', S, F, C, self.m['sol'], N)

    def couleurs_terrain(self, S, F, hr, d, pente):
        """La couleur et la normale de chaque coin de triangle. La forme reste low poly, mais les teintes se fondent
        l'une dans l'autre et la lumière glisse sur les pentes : seules les falaises gardent des facettes nettes."""
        x, y, h = (S * 10).T
        n = fractal(x * .004, -y * .004, 3)                     # de grandes taches, au lieu d'une teinte par triangle
        clair, fonce, roche, neige = (np.array(lineaire(k)) for k in (*self.c['couleurs'], self.c.get('sommets', '#fff1e8')))
        def fondre(C, vers, part): return C + (vers - C) * part[:, None]
        C = fondre(np.tile(fonce, (len(S), 1)), clair, doux(n, .3, .65))
        C = fondre(C, roche, np.maximum(doux(h - hr + n * 90, 130, 260), doux(pente, .55, 1.15)))
        C = fondre(C, neige, doux(h + n * 120, 700, 860))
        # Un bas-côté uni et un peu plus sombre borde la route : elle s'en détache, quel que soit le terrain
        C = fondre(C, fonce * .82, .75 * (1 - doux(d, 125, 260)))
        C = C[F]

        a, b, c = S[F].transpose(1, 0, 2)
        N = np.cross(b - a, c - a)
        aire = np.linalg.norm(N, axis=1)
        raide = np.abs(N[:, 2]) < .5 * aire
        # Normale d'un sommet : la moyenne des triangles autour, sans les falaises
        sommet = np.zeros_like(S)
        for k in range(3):
            np.add.at(sommet, F[~raide][:, k], N[~raide])
        plate = N / np.maximum(aire, 1e-9)[:, None]
        coins = sommet[F] + 1e-9 * plate[:, None]
        coins /= np.linalg.norm(coins, axis=2)[..., None]
        coins = coins * .8 + plate[:, None] * .2                # un reste de facettes, pour le style
        coins = np.where(raide[:, None, None], plate[:, None], coins)
        coins /= np.linalg.norm(coins, axis=2)[..., None]

        # Tout ce qui est raide est en roche : les falaises ne se distinguent plus du reste de la montagne
        C = np.where(raide[:, None, None], roche * .92, C)
        if 'mer' in self.c.get('relief', {}):                   # plages, puis hauts-fonds et large (ou glace)
            mer, z = self.c['relief']['mer'], h[F]
            sable, haut_fond, large = (np.array(lineaire(k)) for k in self.c.get('eaux', ('#f0dcaa', '#4fc9cf', '#2ba6c4')))
            C = C + (sable - C) * (1 - doux(z, mer + 30, mer + 75))[..., None]
            eau = large + (haut_fond - large) * doux(n, .35, .6)[F][..., None]
            C = np.where((z.max(1) <= mer + 1)[:, None, None], eau, C)
        return C, coins

    # ---------- Falaises ----------
    def falaises(self):
        """Habille de roche les endroits où la hauteur saute d'un coup, et les flancs des tunnels : de grandes strates
        régulières, plus calmes à l'œil qu'un éboulis.
        Ce n'est qu'un décor, sans « rayon » : la voiture passe toujours au travers, mais ça ne se devine plus."""
        r = np.random.default_rng(7 + sum(map(ord, self.c['id'])))  # à part, pour ne pas déplacer le reste du décor
        xs, zs = np.linspace(XMIN, XMAX, COLONNES + 1), np.linspace(ZMIN, ZMAX, LIGNES + 1)
        X, Z = np.meshgrid(xs, zs)
        H, d, _ = self.relief(X, Z)
        pente_z, pente_x = np.gradient(H, zs, xs)
        blocs = []

        def colonne(bas, haut, nx, nz, sortie=0.):
            """Empile des strates entre deux points (x, y, z), tournées vers (nx, nz)"""
            (x0, y0, z0), (x1, y1, z1) = bas, haut
            penche = 10 * math.sin(x0 * .006 + z0 * .009)       # les strates ne sont pas tout à fait à plat
            k = math.floor((y0 - 12 - penche) / STRATE)
            while k * STRATE + penche < y1 - 4:
                y = k * STRATE + penche
                f = min(1, max(0, (y + STRATE / 2 - y0) / max(1, y1 - y0)))
                # Une avancée commune à toute la strate, plus un peu de hasard ; le pied s'évase
                avance = 11 + 7 * math.sin(k * 2.4) + 4 * math.sin(x0 * .011 + z0 * .013 + k) + 14 * max(0, 1 - (y - y0) / 45) + sortie
                haut_strate = y + STRATE * 1.12
                blocs.append((x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, math.atan2(nz, nx) + r.uniform(-.05, .05),
                              r.uniform(42, 54), y, min(haut_strate, y1 + 1.5), avance, k, haut_strate >= y1 - 4))
                k += 1

        parois = []
        for dj, di in ((0, 1), (1, 0)):                         # voisins en x, puis en z
            A, B = np.s_[:LIGNES + 1 - dj, :COLONNES + 1 - di], np.s_[dj:, di:]
            for j, i in np.argwhere((np.abs(H[B] - H[A]) > 65) & (np.minimum(d[A], d[B]) > 128)):
                if (i + j) % 2:                                 # un point sur deux suffit, les blocs se recouvrent
                    continue
                p, q = (j, i), (j + dj, i + di)
                if H[p] > H[q]:
                    p, q = q, p
                nx, nz = -(pente_x[p] + pente_x[q]), -(pente_z[p] + pente_z[q])
                l = math.hypot(nx, nz) or 1
                parois.append(((X[p], H[p], Z[p]), (X[q], H[q], Z[q]), nx / l, nz / l))
        # Chaque pan de roche regarde dans la même direction que ses voisins : la paroi devient une surface suivie
        if parois:
            lieu, sens = np.array([(p[0][0], p[0][2]) for p in parois]), np.array([p[2:] for p in parois])
            for (bas, haut, *_), ici in zip(parois, lieu):
                voisins = np.hypot(*(lieu - ici).T) < 130
                if voisins.sum() < 5:                           # un bout de pente isolé : une dalle seule y flotterait
                    continue
                nx, nz = sens[voisins].sum(0)
                l = math.hypot(nx, nz) or 1
                colonne(bas, haut, nx / l, nz / l)

        for a, b in self.zones('tunnels'):                      # le tunnel semble creusé dans un éperon rocheux
            for i in np.arange(a + 2.5, b - 2, .8):
                ux, uz = self.t.direction(int(i))
                for s in (1, -1):
                    x, y, z = self.t.bord(i, s * 156)      # l'arrière des blocs s'arrête à la paroi, sans entrer dans le tunnel
                    x2, _, z2 = self.t.bord(i, s * 148)
                    if self.t.proche(np.array([x]), np.array([z]))[0][0] > 146:
                        colonne((x, y - 14, z), (x2, y + 112 + 14 * math.sin(i * 1.7), z2), -uz * s, ux * s)
        if not blocs:
            return

        # Chaque bloc : huit coins un peu de travers, quatre faces (le dos et le dessous ne se voient pas)
        S, F, C = [], [], []
        clair, _, roche = (np.array(lineaire(k)) for k in self.c['couleurs'])
        for x, z, angle, demi, y0, y1, avance, k, sommet in blocs:
            c, s, n = math.cos(angle), math.sin(angle), len(S)
            for y, recul in ((y0, 0), (y1, 7)):
                for u, w in ((avance - recul, -demi), (avance - recul, demi), (-34, demi), (-34, -demi)):
                    u, w, h = u + r.uniform(-3, 3), w + r.uniform(-3, 3), y - r.uniform(0, 3)
                    S.append(((x + c * u - s * w) / 10, -(z + s * u + c * w) / 10, h / 10))
            for a, b, e, g in ((0, 1, 5, 4), (4, 5, 6, 7), (1, 2, 6, 5), (3, 0, 4, 7)):
                F += [(n + a, n + e, n + b), (n + a, n + g, n + e)]     # deux facettes par face, tournées vers l'extérieur
            ton = roche * (.88 + .09 * math.sin(k * 2.1))       # la même teinte pour toute la strate
            dessus = clair * .9 if sommet else ton * 1.08       # l'herbe ne pousse que tout en haut
            C += [ton, ton, dessus, dessus, ton * .95, ton * .95, ton * .95, ton * .95]
        self.maillage_rapide('Falaises', np.array(S), np.array(F), np.clip(C, 0, 1), self.m['falaise'])

    def maillage_rapide(self, nom, S, F, C, mat, N=None):
        """C : une couleur par face, ou une par coin. N : une normale par coin ; sans elle, les faces sont plates."""
        me = bpy.data.meshes.new(nom)
        me.vertices.add(len(S)); me.vertices.foreach_set('co', S.astype('f').ravel())
        me.loops.add(F.size); me.loops.foreach_set('vertex_index', F.astype('i').ravel())
        me.polygons.add(len(F)); me.polygons.foreach_set('loop_start', np.arange(0, F.size, F.shape[1], dtype='i'))
        me.update(calc_edges=True)
        me.polygons.foreach_set('use_smooth', [N is not None] * len(F))
        if C.ndim == 2:
            C = np.repeat(C[:, None], F.shape[1], axis=1)
        C = C.reshape(-1, 3)
        att = me.color_attributes.new('Couleur', 'BYTE_COLOR', 'CORNER')
        att.data.foreach_set('color', np.c_[C, np.ones(len(C))].astype('f').ravel())
        me.color_attributes.active_color = att
        me.materials.append(mat)
        me.validate()
        if N is not None:
            me.normals_split_custom_set(N.reshape(-1, 3).tolist())
        ob = bpy.data.objects.new(nom, me)
        ob.parent = self.groupe
        bpy.context.scene.collection.objects.link(ob)
        return ob

    def hauteur(self, x, z):
        return float(self.relief(np.array([x], float), np.array([z], float))[0][0])

    # ---------- Route ----------
    def couleurs_route(self):
        """La couleur de la piste et celle de ses bords. La même règle partout : la piste garde la teinte du circuit, mais elle est
        toujours nettement plus sombre ou plus claire que le sol à côté, et ses bords sont presque blancs."""
        piste = np.array(lineaire(self.c.get('piste') or ('#8d8078' if 'neige' in self.c['vegetation'] else '#b98058')))
        sol = clarte(np.array(lineaire(self.c['couleurs'][1])) * .82)
        ecart = CONTRASTE * (1.8 if sol > .4 else 1)            # sur la neige, les bords clairs ne suffisent pas : piste bien sombre
        voulu = sol / ecart if sol > SOL_SOMBRE else sol * ecart + .03
        ici, plus_claire = clarte(piste), voulu > sol
        if max(ici, sol) / min(ici, sol) < ecart or plus_claire:
            piste = piste * voulu / ici
        gris = .5 if plus_claire else .08                       # éclaircie, une couleur vive deviendrait criarde
        piste = piste * (1 - gris) + clarte(piste) * gris
        bord = np.array(lineaire('#fff4e0')) * .8 + piste / max(piste) * .12
        return piste, np.minimum(bord, 1)

    def route(self):
        t, div = self.t, 2
        #        décalage, hauteur, ton de la bande qui commence ici : talus, bord clair, piste, traces de roues un peu plus sombres
        coupe = [(-97, -9, 'talus'), (-90, 0, 'bord'), (-79, 0, 1.06), (-52, 0, .92), (-18, 0, 1.06),
                 (18, 0, .92), (52, 0, 1.06), (79, 0, 'bord'), (90, 0, 'talus'), (97, -9, None)]
        piste, bord = self.couleurs_route()

        def teinte(ton):
            return bord if ton == 'bord' else piste * (.7 if ton == 'talus' else ton)

        def point(u, o, h):
            x, y, z = t.bord(u, o, h)
            return x / 10, -z / 10, y / 10

        bandes = [teinte(c) for *_, c in coupe[:-1]]
        S, F, C, n = [], [], [], len(coupe)
        pas = np.arange(0, (t.nb - 1) * div + 1) / div
        for i, u in enumerate(pas):
            mur = t.murs(int(u))
            S += [point(u, math.copysign(90, o), -3) if mur and abs(o) > 90 else point(u, o, h) for o, h, _ in coupe]
            if i:
                k = (i - 1) * n
                F += [(k + j, k + j + 1, k + n + j + 1, k + n + j) for j in range(n - 1)]
                C += bandes
        # Bouts de la route : la coupe tourne autour du premier et du dernier point, comme le sol du jeu
        for i, sens in ((0, -1), (t.nb - 1, 1)):
            ux, uz = t.direction(i)
            demi = [(0, 0, None)] + coupe[5:]
            k0, m, pas_angle = len(S), len(demi), 16
            for a in range(pas_angle + 1):
                an = math.pi * (a / pas_angle - .5)
                dx, dz = sens * ux * math.cos(an) - uz * math.sin(an), sens * uz * math.cos(an) + ux * math.sin(an)
                S += [((t.x[i] + dx * o) / 10, -(t.z[i] + dz * o) / 10, (t.h[i] + .5 + h) / 10) for o, h, _ in demi]
                if a:
                    k = k0 + (a - 1) * m
                    F += [(k + j, k + j + 1, k + m + j + 1, k + m + j) for j in range(m - 1)]
                    C += bandes[4:]
        # Quelques dalles à peine plus claires : elles donnent la vitesse, sans attirer l'œil
        for i in range(2, t.nb - 3):
            for numero in range(4):
                u, o = i + self.alea.uniform(0, .75), self.alea.uniform(-74, 66)
                if numero:                                      # tirages gardés : ils décident aussi de la taille des arbres
                    continue
                k = len(S)
                S += [point(u + a, o + b, .55) for a, b in ((0, 0), (0, 10), (.2, 10), (.2, 0))]
                F.append((k, k + 1, k + 2, k + 3))
                C.append(teinte(1.18))
        self.maillage_rapide('Route', np.array(S), np.array(F), np.array(C), self.m['route'])

        S, F = [], []                                           # plaques de verglas
        for a, b in self.c.get('verglas', []):
            i0, i1 = math.ceil(a * t.nb), int(b * t.nb)
            for i in range(i0, i1 + 1):
                k = len(S)
                S += [t.bord(i, o, 1.2) for o in (-88, -30, 30, 88)]
                if i > i0:
                    F += [(k - 4 + j, k - 3 + j, k + 1 + j, k + j) for j in range(3)]
        if S:
            self.surface('Verglas', S, F, self.m['glace'])

    # ---------- Prototypes : un seul maillage pour tous les exemplaires ----------
    def prototype(self, nom, objets):
        ob = fusionner(nom, objets)
        me = ob.data
        bpy.data.objects.remove(ob)
        me.use_fake_user = True
        return me

    def tas(self, mat, rayon, graine, aplat=.8, sub=1):
        """Rocher : une sphère bosselée"""
        r = np.random.default_rng(graine)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=rayon)
        dirs = r.normal(size=(9, 3)); dirs /= np.linalg.norm(dirs, axis=1)[:, None]
        coupes = r.uniform(.66, .95, 9) * rayon
        for v in bm.verts:
            for d, c in zip(dirs, coupes):                      # rabote selon des plans : facettes de roche
                e = v.co.x * d[0] + v.co.y * d[1] + v.co.z * d[2]
                if e > c:
                    v.co -= Vector(d) * (e - c)
            v.co.z *= aplat
        return depuis_bmesh('roc', bm, mat, 22)

    def sapin(self, graine, neige=False):
        """Un tronc carré et des cônes à six faces"""
        r = np.random.default_rng(graine)
        vert, blanc = matiere('Aiguilles', '#27573a', .95), matiere('Neige', '#f1f6fc', .9)
        etages = [(2.0, 2.5, 4.4), (4.3, 1.9, 4.0)] if graine % 2 else [(2.0, 2.4, 7.2)]
        obs = [boite(self.m['bois'], (.7, .7, 3.4), (0, 0, .7))]
        for z, rayon, haut in etages:
            cone = tube(vert, (0, 0, z), (0, 0, z + haut), rayon, 6, 0)
            obs.append(cone)
            if neige:                                           # bonnet blanc sur la pointe
                obs.append(tube(blanc, (0, 0, z + haut * .50), (0, 0, z + haut + .12), rayon * .56, 6, 0))
        return obs

    def cactus(self, graine):
        r = np.random.default_rng(graine)
        m = matiere('Cactus', '#4f7f45', .9)
        h = r.uniform(4.6, 6.4)
        obs = [tube(m, (0, 0, -1), (0, 0, h), .52, 10, .46), sphere(m, (0, 0, h), (.46, .46, .42), 10, 6)]
        for s in (1, -1)[:1 + graine % 2]:
            z, l, a = r.uniform(1.8, 3), r.uniform(1.2, 2.2), r.uniform(-.5, .5)
            p = (s * 1.35 * math.cos(a), 1.35 * math.sin(a), z)
            obs += [tube(m, (0, 0, z - .1), p, .30, 9), sphere(m, p, (.31,) * 3, 10, 6),
                    tube(m, p, (p[0], p[1], z + l), .30, 9, .26), sphere(m, (p[0], p[1], z + l), (.26,) * 3, 10, 6)]
        return obs

    def arbre_mort(self, graine):
        r = np.random.default_rng(graine)
        m = matiere('Bois_brule', '#2a2024', 1.)
        obs = [tube(m, (0, 0, -1), (.2, .1, 3.2), .38, 7, .24), tube(m, (.2, .1, 3.1), (-.2, .3, 6.2), .24, 6, .06)]
        for i in range(6):
            z, a = 2 + i * .62, r.uniform(0, 6.28)
            l = r.uniform(1.2, 2.2) * (1 - i * .08)
            b = (math.cos(a) * l, math.sin(a) * l, z + l * .75)
            obs += [tube(m, (.15, .1, z), b, .12, 5, .04), tube(m, [v * .6 + w * .4 for v, w in zip(b, (.15, .1, z))], (b[0] * .7 - b[1] * .4, b[1] * .7 + b[0] * .4, b[2] + .5), .06, 4, .02)]
        return obs

    def palmier(self, graine):
        """Un tronc courbé et une couronne de palmes pliées en deux"""
        r = np.random.default_rng(graine)
        tronc, vert, vert2, coco = matiere('Tronc_palmier', '#a07a50', .95), matiere('Palme', '#3f9a4a', .9), matiere('Palme_claire', '#63b552', .9), matiere('Coco', '#5a3a24', .9)
        penche, h = r.uniform(.5, 1.5), r.uniform(5.6, 7.2)
        P = [(penche * (k / 4) ** 2, 0, -1 + (h + 1) * k / 4) for k in range(5)]
        obs = [tube(tronc, P[k], P[k + 1], .42 - .05 * k, 6, .34 - .05 * k) for k in range(4)]
        x, _, z = P[-1]
        for k in range(7):
            a, l = 6.283 * k / 7 + r.uniform(-.2, .2), r.uniform(2.7, 3.4)
            c, s = math.cos(a), math.sin(a)
            def p(u, w, dz): return (x + c * u - s * w, s * u + c * w, z + dz)
            V = [p(0, 0, 0), p(l * .5, .62, .25), p(l * .5, 0, .62), p(l * .5, -.62, .25), p(l, 0, -1.0)]
            F = [(0, 1, 2), (0, 2, 3), (1, 4, 2), (2, 4, 3)]
            obs.append(objet('palme', V + [(a, b, h - .06) for a, b, h in V], F + [tuple(5 + i for i in f[::-1]) for f in F], [vert if k % 2 else vert2], lisse=1))
        for k in range(3):
            obs.append(sphere(coco, (x + .32 * math.cos(k * 2.1), .32 * math.sin(k * 2.1), z - .25), (.24,) * 3, 6, 4))
        return obs

    def arbre_automne(self, graine):
        """Un tronc et des boules de feuilles à facettes ; chaque prototype a sa couleur"""
        r = np.random.default_rng(graine)
        teintes = [('#c8472a', '#e06a2c'), ('#e0962c', '#f0b840'), ('#a83a2a', '#d9772e')][graine % 3]
        feuilles = [matiere(f'Feuilles_{graine % 3}_{k}', t, .95) for k, t in enumerate(teintes)]
        obs = [tube(matiere('Tronc_automne', '#5c4030', .95), (0, 0, -1), (0, 0, 3.4), .42, 6, .3)]
        for k, (x, y, z, e) in enumerate([(0, 0, 4.6, 2.1), (1.1, .5, 3.7, 1.4), (-1.0, -.6, 4.0, 1.5), (.1, .2, 6.2, 1.3)]):
            o = self.tas(feuilles[k % 2], e * r.uniform(.92, 1.08), graine * 10 + k, .85)
            o.location = (x, y, z)
            obs.append(o)
        return obs

    def champignon(self, graine, taille=1.):
        """Un pied évasé et un chapeau à pois"""
        r = np.random.default_rng(graine)
        pied, dessous = matiere('Pied', '#e9dcc8', .9), matiere('Lamelles', '#c9b2c9', .9)
        chapeau = matiere(f'Chapeau_{graine % 3}', ['#d23f78', '#7a4fd0', '#25a7a0'][graine % 3], .8)
        pois = matiere('Pois', '#ffe9b8', .5, 0, 1, .9)
        h, l = r.uniform(4.2, 6) * taille, r.uniform(2.2, 3) * taille
        obs = [tube(pied, (0, 0, -1 * taille), (0, 0, h * .55), .75 * taille, 7, .5 * taille), tube(pied, (0, 0, h * .55), (0, 0, h), .5 * taille, 7, .6 * taille),
               tube(dessous, (0, 0, h - .35 * taille), (0, 0, h), .7 * taille, 9, l),
               tube(chapeau, (0, 0, h), (0, 0, h + .9 * taille), l, 9, l * .78), tube(chapeau, (0, 0, h + .9 * taille), (0, 0, h + 1.7 * taille), l * .78, 9, l * .12)]
        for k in range(6):
            a = 6.283 * k / 6 + r.uniform(-.25, .25)
            d, z = (l * .86, h + .55 * taille) if k % 2 else (l * .48, h + 1.28 * taille)
            obs.append(sphere(pois, (d * math.cos(a), d * math.sin(a), z), (.3 * taille, .3 * taille, .2 * taille), 6, 4))
        return obs

    def fusee(self, graine):
        """Le matériel d'une base lunaire : une antenne, un dôme ou un module posé sur ses pieds"""
        blanc, or_, acier, bleu = matiere('Coque', '#e9ebf2', .5), matiere('Feuille_or', '#d9a441', .4, .4), self.m['acier'], matiere('Hublot', '#6fd8ff', .3, 0, 1, .9)
        if graine % 3 == 0:                                     # antenne parabolique
            return [tube(acier, (0, 0, -1), (0, 0, 4.2), .22, 6), tube(blanc, (0, 0, 4.2), (.75, 0, 5.1), .3, 9, 1.7),
                    tube(or_, (.75, 0, 5.1), (1.5, 0, 6), .07, 4), sphere(self.m['rouge'], (1.5, 0, 6), (.2,) * 3, 6, 4)]
        if graine % 3 == 1:                                     # dôme
            return [sphere(blanc, (0, 0, 0), (2.1, 2.1, 1.9), 8, 6), tube(acier, (0, 0, -.6), (0, 0, .35), 2.25, 8)] + \
                   [boite(bleu, (.2, .8, .55), (1.98 * math.cos(a), 1.98 * math.sin(a), .75), (0, 0, a)) for a in (.4, 1.9, 3.5, 5.2)]
        obs = [tube(or_, (0, 0, 1.4), (0, 0, 2.8), 1.35, 8), tube(blanc, (0, 0, 2.8), (0, 0, 4.2), 1.1, 8, .55), boite(bleu, (.2, .7, .5), (.95, 0, 3.3))]
        for k in range(4):
            a = .785 + k * 1.571
            c, s = math.cos(a), math.sin(a)
            obs += [tube(acier, (c, s, 1.7), (2.2 * c, 2.2 * s, -.2), .11, 5), tube(acier, (2.2 * c, 2.2 * s, -.3), (2.2 * c, 2.2 * s, 0), .4, 6)]
        return obs

    def cristal(self, graine):
        """Un bouquet de cristaux de glace"""
        r = np.random.default_rng(graine)
        teintes = [matiere('Cristal', '#8fd8f2', .25), matiere('Cristal_clair', '#d4f3ff', .25), matiere('Cristal_bleu', '#4fa6dc', .25)]
        obs = []
        for k in range(5):
            a, penche, h = 6.283 * k / 5 + r.uniform(-.3, .3), (0 if k == 0 else r.uniform(.8, 1.9)), r.uniform(2.6, 4.2) + (2.6 if k == 0 else 0)
            x, y = math.cos(a), math.sin(a)
            bas, haut = (x * .35, y * .35, -.8), (x * penche, y * penche, h)
            pointe = [u + (u - v) * .22 for u, v in zip(haut, bas)]
            obs += [tube(teintes[k % 3], bas, haut, .5, 6, .42), tube(teintes[k % 3], haut, pointe, .42, 6, 0)]
        return obs

    def concretion(self, graine):
        """Des terrasses de calcaire empilées, avec de l'eau turquoise au sommet"""
        r = np.random.default_rng(graine)
        roches, eau = [matiere('Calcaire', '#efe2c6', .95), matiere('Calcaire_ocre', '#d98a4a', .95)], matiere('Bassin', '#43c6c9', .2)
        obs, z, l, n = [], -.6, r.uniform(2.1, 2.7), 3 + graine % 3
        for k in range(n):
            h = r.uniform(.7, 1.2)
            x, y = r.uniform(-.25, .25), r.uniform(-.25, .25)
            obs.append(tube(roches[k % 2], (x, y, z), (x, y, z + h), l, 9, l * .92))
            z, l = z + h, l * .76
        return obs + [tube(eau, (x, y, z), (x, y, z + .06), l * 1.05, 9)]

    def colonne(self, graine):
        """Les restes d'un temple : une colonne entière, une colonne brisée ou une arche"""
        r = np.random.default_rng(graine)
        clair, sombre, mousse = matiere('Marbre', '#e6d3b0', .9), matiere('Marbre_use', '#c2a47c', .95), matiere('Lierre', '#6f8f4a', .95)
        def fut(x, h):
            return [boite(sombre, (1.9, 1.9, .7), (x, 0, 0)), tube(clair, (x, 0, .3), (x, 0, h), .72, 8, .62)] + \
                   [tube(sombre, (x, 0, z), (x, 0, z + .16), .76, 8) for z in np.arange(1.6, h - .6, 1.6)]
        if graine % 3 == 0:
            return fut(0, 6.4) + [boite(clair, (1.9, 1.9, .6), (0, 0, 6.7)), self.tas(mousse, .7, graine, .5)]
        if graine % 3 == 1:
            morceau = tube(clair, (1.4, 1.3, .55), (3.4, .4, .5), .6, 8)
            return fut(0, 3.1) + [tube(sombre, (0, 0, 3.1), (.12, 0, 3.7), .62, 8, .2), morceau]
        return fut(-1.5, 5) + fut(1.5, 5) + [boite(clair, (5, 1.7, .9), (0, 0, 5.45)), boite(sombre, (4.2, 1.4, .5), (0, 0, 6.1))]

    def immeuble(self, graine):
        """Une tour de nuit : des étages allumés et une enseigne"""
        r = np.random.default_rng(graine)
        mur = matiere(f'Tour_{graine % 3}', ['#2c2f55', '#3a2f63', '#23375a'][graine % 3], .7)
        neon = matiere(f'Neon_{graine % 3}', ['#ff4fb4', '#3fe8ff', '#ffd23f'][graine % 3], .4, 0, 1, 1.)
        fenetre = matiere('Fenetre', '#ffe2a0', .4, 0, 1, .9)
        h, l = r.uniform(7, 13), r.uniform(2.3, 3)
        obs = [boite(mur, (l, l, h + 2), (0, 0, h / 2 - 1)), boite(neon, (l + .16, l + .16, .16), (0, 0, h - .5)), tube(self.m['acier'], (.3, .3, h), (.3, .3, h + 1.8), .07, 4)]
        for z in np.arange(1.4, h - 1.4, 1.5):
            for a in range(4):
                if r.random() < .7:
                    c, s, d = math.cos(a * 1.5708), math.sin(a * 1.5708), r.uniform(-.5, .5)
                    obs.append(boite(fenetre, (.08, r.uniform(.5, 1.1), .55), (c * l / 2 - s * d, s * l / 2 + c * d, z), (0, 0, a * 1.5708)))
        return obs + [boite(neon, (.18, .5, h * .4), (l / 2 + .25, l * .3, h * .55))]

    def petits(self, sorte):
        """Petit décor près de la route : sans « rayon », la voiture passe au travers"""
        if sorte == 'palmier':                                  # buissons et étoiles de mer
            buisson, etoile = matiere('Buisson', '#57a84a', .95), matiere('Etoile', '#f0703c', .9)
            branches = [(1.0 * math.cos(k * 1.2566), 1.0 * math.sin(k * 1.2566)) for k in range(5)]
            return [[self.tas(buisson, .9, 41, .7)], [tube(etoile, (0, 0, .12), (x * .55, y * .55, .04), .17, 4, .05) for x, y in branches]]
        if sorte == 'arbre-automne':                            # citrouilles et tas de feuilles
            orange, tige = matiere('Citrouille', '#e8791c', .85), matiere('Tige', '#4d6b35', .95)
            tas = self.tas(matiere('Tas_feuilles', '#d0622a', 1.), 1.1, 43, .35)
            return [[sphere(orange, (0, 0, .4), (.62, .62, .48), 8, 5), tube(tige, (0, 0, .8), (.08, 0, 1.15), .09, 5, .06)], [tas]]
        if sorte == 'champignon':
            return [self.champignon(k, .2) for k in (4, 5, 6)]
        if sorte == 'fusee':                                    # cailloux et drapeau
            return [[self.tas(self.m['roche'], .9, 51, .6)], [tube(self.m['acier'], (0, 0, 0), (0, 0, 1.9), .05, 4), boite(self.m['rouge'], (.9, .05, .55), (.45, 0, 1.6))]]
        if sorte == 'cristal':
            glace = matiere('Cristal_clair', '#d4f3ff', .25)
            return [[tube(glace, (0, 0, -.2), (.25, 0, 1.2), .28, 5, 0), tube(glace, (.3, .3, -.2), (.7, .5, .7), .2, 5, 0)], [self.tas(matiere('Congere', '#f4faff', .95), 1., 53, .45)]]
        if sorte == 'concretion':
            return [[self.tas(matiere('Calcaire', '#efe2c6', .95), .9, 55, .5)], [self.tas(matiere('Buisson_sec', '#9a8a4a', .95), .7, 57, .8)]]
        if sorte == 'colonne':
            return [[boite(matiere('Marbre_use', '#c2a47c', .95), (1.1, .8, .7), (0, 0, .25), (0, 0, .4))], [self.tas(matiere('Lierre', '#6f8f4a', .95), .8, 59, .6)]]
        if sorte == 'immeuble':                                 # bornes lumineuses et caisses
            return [[boite(matiere(f'Neon_{k}', c, .4, 0, 1, 1.), (.35, .35, 1.1), (0, 0, .5))] for k, c in ((0, '#ff4fb4'), (1, '#3fe8ff'))]
        return []

    # ---------- Décor ----------
    def decor(self):
        t, m, r = self.t, self.m, self.alea
        sorte = self.c['vegetation']
        fab = {'sapin': self.sapin, 'sapin-neige': lambda g: self.sapin(g, True), 'cactus': self.cactus, 'arbre-mort': self.arbre_mort,
               'palmier': self.palmier, 'arbre-automne': self.arbre_automne, 'champignon': self.champignon, 'fusee': self.fusee, 'cristal': self.cristal,
               'concretion': self.concretion, 'colonne': self.colonne, 'immeuble': self.immeuble}[sorte]
        rayon = {'immeuble': 17, 'concretion': 17, 'fusee': 14}.get(sorte, 9)
        plantes = [self.prototype(f'{sorte}_{k}', fab(k + 3)) for k in range(3)]
        rochers = [self.prototype(f'Rocher_{k}', [self.tas(m['roche'], 1.75, k + 11)]) for k in range(3)]
        borne = {}
        for nom, haut in (('rouge', m['rouge']), ('blanche', m['blanc'])):
            borne[nom] = self.prototype('Borne_' + nom, [boite(haut, (.6, .6, 1.8), (0, 0, .5))])

        # Arbres du jeu d'origine, aux mêmes endroits
        lieux = np.array([((k * 977) % 4200 - 700, (k * 613 + k * k * 7) % 3400 - 650) for k in range(700)], float)
        haut, d, _ = self.relief(*lieux.T)
        # Ni sur un geyser, ni devant un portail, ni sur une flèche
        libres = [p[:2] for p in self.c.get('geysers', []) + self.c.get('accelerateurs', [])]
        libres += [p[cle] for p in self.c.get('portails', []) for cle in ('entree', 'sortie')]
        gene = lambda x, z: any(math.hypot(x - a, z - b) < 95 for a, b in libres)
        mer = self.c.get('relief', {}).get('mer', -1e9)
        for k, (x, z) in enumerate(lieux):
            if d[k] > 160 and haut[k] < 650 and haut[k] > mer + 2 and not gene(x, z):    # rien ne pousse dans l'eau
                self.poser('Arbre', plantes[k % 3], x, haut[k] - 2, z, r.uniform(0, 6.28), r.uniform(.9, 1.1), rayon=rayon)

        for k in range(12, t.nb - 10, 13):                      # rochers au bord de la piste
            x, _, z = t.bord(k, 122 if k % 2 else -122)
            if t.murs(k) or t.proche(np.array([x]), np.array([z]))[0][0] < 110 or gene(x, z):
                continue
            self.poser('Rocher', rochers[k % 3], x, self.hauteur(x, z) + 5, z, r.uniform(0, 6.28), rayon=14)
        r2 = np.random.default_rng(3 + sum(map(ord, self.c['id'])))
        petits = [self.prototype(f'Petit_{k}', obs) for k, obs in enumerate(self.petits(sorte))]
        for k in range(4, t.nb - 4) if petits else ():
            for cote in (-1, 1):
                x, _, z = t.bord(k, cote * r2.uniform(150, 300))
                p, e, a, tirage = int(r2.integers(len(petits))), r2.uniform(.8, 1.7), r2.uniform(0, 6.28), r2.random()
                y, dist = self.hauteur(x, z), t.proche(np.array([x]), np.array([z]))[0][0]
                if tirage < .25 and not t.murs(k) and dist > 140 and y > mer + 2:
                    self.poser('Petit', petits[p], x, y, z, a, e)
        for k in range(2, t.nb, 2):
            if t.murs(k):
                continue
            for cote in (-96, 96):
                x, y, z = t.bord(k, cote)
                ux, uz = t.direction(k)
                self.poser('Borne', borne['rouge' if k % 4 else 'blanche'], x, y - 3, z, -math.atan2(uz, ux))
        for i, sens in ((0, -1), (t.nb - 1, 1)):                # et autour des deux bouts de la route
            ux, uz = t.direction(i)
            for k in range(7):
                an = math.pi * ((k + .5) / 7 - .5)
                dx, dz = sens * ux * math.cos(an) - uz * math.sin(an), sens * uz * math.cos(an) + ux * math.sin(an)
                self.poser('Borne', borne['blanche' if k % 2 else 'rouge'], t.x[i] + dx * 96, t.h[i] - 2.5, t.z[i] + dz * 96, -math.atan2(dx, -dz))

    # ---------- Ponts, tunnels, portiques ----------
    def zones(self, cle):
        for a, b in self.c.get(cle, []):
            yield math.ceil(a * self.t.nb), min(int(b * self.t.nb) + 1, self.t.nb - 1)

    def ruban(self, nom, i0, i1, profil, mats, ids=None, ferme=True, lisse=35, bouts=True):
        """Étire un profil [(côté, hauteur)] le long de la route"""
        S, F, I, n = [], [], [], len(profil)
        for i in range(i0, i1 + 1):
            S += [self.t.bord(i, o, h) for o, h in profil]
        for i in range(i1 - i0):
            for j in range(n if ferme else n - 1):
                F.append((i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j))
                I.append(ids[j] if ids else 0)
        if ferme and bouts:
            F += [tuple(range(n)), tuple(range((i1 - i0) * n, (i1 - i0 + 1) * n))]
            I += [0, 0]
        ob = self.surface(nom, S, F, mats, I, lisse)
        normales(ob)
        adoucir(ob, lisse)
        return ob

    def poutre(self, mat, a, b, ep):
        """Poutre carrée entre deux points donnés en unités du jeu"""
        A, B = (Vector((p[0] / 10, -p[2] / 10, p[1] / 10)) for p in (a, b))
        ob = boite(mat, ((B - A).length, ep / 10, ep / 10), (A + B) / 2, (B - A).to_track_quat('X', 'Z').to_euler())
        return ob

    def ponts(self):
        t, m = self.t, self.m
        for a, b in self.zones('ponts'):
            self.ruban('Tablier', a, b, [(-97, -1), (97, -1), (97, -13), (60, -20), (-60, -20), (-97, -13)], m['bois'], lisse=20)
            pieces = []
            for s in (1, -1):
                for h, e in ((24, 5), (12, 3)):
                    self.ruban('Lisse', a, b, [(s * 92, h), (s * (92 + e), h), (s * (92 + e), h - e), (s * 92, h - e)], m['bois2'], lisse=20)
                for i in range(a, b + 1):
                    pieces.append(self.poutre(m['bois'], t.bord(i, s * 94, -8), t.bord(i, s * 94, 29), 6))
            for i in range(a + 1, b, 4):                        # chevalets
                haut = {s: t.bord(i, s * 62, -14) for s in (1, -1)}
                bas = {s: t.bord(i, s * 92, 0) for s in (1, -1)}
                sol = {s: self.hauteur(bas[s][0], bas[s][2]) - 14 for s in (1, -1)}
                if min(haut[1][1] - sol[1], haut[-1][1] - sol[-1]) < 30:
                    continue
                pied = {s: (bas[s][0], sol[s], bas[s][2]) for s in (1, -1)}
                mix = lambda s, f: tuple(h + (p - h) * f for h, p in zip(haut[s], pied[s]))
                for s in (1, -1):
                    pieces.append(self.poutre(m['bois'], haut[s], pied[s], 13))
                for f0, f1 in ((.02, .33), (.33, .66), (.66, .97)):
                    pieces += [self.poutre(m['bois2'], mix(1, f0), mix(-1, f1), 6), self.poutre(m['bois2'], mix(-1, f0), mix(1, f1), 6), self.poutre(m['bois'], mix(1, f1), mix(-1, f1), 8)]
            fusionner('Charpente', pieces, parent=self.groupe)

    def tunnels(self):
        t, m = self.t, self.m
        arc = lambda r, rh, y0, n=5: [(r * math.cos(math.pi * k / n), y0 + rh * math.sin(math.pi * k / n)) for k in range(n + 1)]
        dedans = [(100, -12)] + arc(100, 62, 52) + [(-100, -12)]
        dehors = [(-128, -20)] + arc(128, 84, 54)[::-1] + [(128, -20)]
        for a, b in self.zones('tunnels'):
            n = len(dedans)
            ids = [1] * (n - 1) + [0] * (len(dehors) + 1)
            self.ruban('Tunnel', a, b, dedans + dehors, [m['roche'], m['pierre']], ids, lisse=40)
            pieces, blocs = [], []
            for i in range(a + 2, b - 1, 5):
                for s in (1, -1):
                    p, q = t.bord(i, s * 97, 58), t.bord(min(i + 1, b), s * 97, 58)
                    pieces.append(self.poutre(m['lampe'], p, [u + (v - u) * .3 for u, v in zip(p, q)], 5))
            for i in (a, b):                                    # entrées maçonnées
                ux, uz = t.direction(i)
                for k in range(9):
                    an = math.pi * k / 8
                    x, y, z = t.bord(i, 114 * math.cos(an), 52 + 74 * math.sin(an))
                    blocs.append(boite(m['pierre2'], (2.6, 4.2, 3.4), (x / 10, -z / 10, y / 10), (0, 0, 0)))
                    blocs[-1].rotation_euler = (Matrix.Rotation(-math.atan2(uz, ux), 4, 'Z') @ Matrix.Rotation(an - math.pi / 2, 4, 'X').inverted()).to_euler()
                for s in (1, -1):
                    for h in (2, 24, 46):
                        x, y, z = t.bord(i, s * 114, h)
                        blocs.append(boite(m['pierre2'], (2.8, 3.4, 2.15), (x / 10, -z / 10, y / 10), (0, 0, -math.atan2(uz, ux))))
            fusionner('Lampes', pieces, parent=self.groupe)
            fusionner('Entrees', blocs, parent=self.groupe)

    def portiques(self):
        """Portiques de départ et d'arrivée, avec leur banderole"""
        t, m = self.t, self.m
        for i, mot, fond, encre in ((3, 'DÉPART', m['blanc'], m['noir']), (t.nb - 5, 'ARRIVÉE', m['rouge'], m['blanc'])):
            ux, uz = t.direction(i)
            angle = -math.atan2(uz, ux)
            ob = [boite(fond, (.7, 20.4, 2.4), (0, 0, 9.0))]
            for s in (1, -1):
                ob.append(boite(fond, (1.0, 1.0, 11.4), (0, s * 9.9, 4.6)))
                ob.append(boite(m['noir'], (2.2, 2.2, .9), (0, s * 9.9, 0)))
                ob.append(texte(encre, mot, 2.1, (-s * .36, 0, 8.95), (math.pi / 2, 0, -s * math.pi / 2), .02))
            for k in range(14):                                 # damier
                for l in range(2):
                    ob.append(boite(m['noir'] if (k + l) % 2 else m['blanc'], (.76, 1.4, .7), (0, -9.1 + k * 1.4, 7.4 - l * .7)))
            p = fusionner('Portique', ob, parent=self.groupe)
            p.location = (t.x[i] / 10, -t.z[i] / 10, t.h[i] / 10)
            p.rotation_euler = (0, 0, angle)
            for s in (1, -1):
                x, y, z = t.bord(i, s * 95)
                v = vide('Poteau', (x / 10, -z / 10, y / 10), self.groupe)
                v['rayon'] = .8
        # Ligne au sol
        for i in (3, t.nb - 5):
            S, F, I = [], [], []
            for k in range(12):
                for l in range(2):
                    n = len(S)
                    S += [t.bord(i + (l + a) * .16, -90 + (k + b) * 15, .9) for a, b in ((0, 0), (0, 1), (1, 1), (1, 0))]
                    F.append((n, n + 1, n + 2, n + 3)); I.append((k + l) % 2)
            self.surface('Ligne', S, F, [m['blanc'], m['noir']], I)

    def construire(self):
        self.terrain(); self.falaises(); self.route(); self.decor(); self.ponts(); self.tunnels(); self.portiques()


def principal():
    circuits = json.load(open(os.path.join(RACINE, 'donnees', 'circuits.json'), encoding='utf-8'))
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for c in circuits:
        if args and c['id'] not in args:
            continue
        scene_vide()
        Circuit(c).construire()
        enregistrer('circuits', c['id'])
        print('###', c['id'], len(bpy.data.objects), 'objets')


if __name__ == '__main__':
    principal()

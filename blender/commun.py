"""Outils partagés par les scripts Blender : matières, formes simples et export.

Repère Blender : X vers l'avant, Y vers la gauche, Z vers le haut, en mètres.
Dans le jeu, 1 mètre vaut 10 unités.

Style low poly : peu de faces, aucune arête adoucie, une couleur unie par face.
"""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def scene_vide():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'


# ---------- Matières ----------

def lineaire(hexa):
    """'#rrggbb' vers la couleur linéaire attendue par Blender."""
    def canal(v):
        v /= 255
        return v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
    return tuple(canal(int(hexa[i:i + 2], 16)) for i in (1, 3, 5))


def matiere(nom, couleur='#ffffff', rugosite=.6, metal=0., opacite=1., lumiere=0., couleur_sommets=False):
    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    p = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    rgba = (*lineaire(couleur), 1)
    p.inputs['Base Color'].default_value = rgba
    p.inputs['Roughness'].default_value = rugosite
    p.inputs['Metallic'].default_value = metal
    p.inputs['Alpha'].default_value = opacite
    if opacite < 1:
        m.surface_render_method = 'BLENDED'
    if lumiere:
        p.inputs['Emission Color'].default_value = rgba
        p.inputs['Emission Strength'].default_value = lumiere
    if couleur_sommets:
        n = m.node_tree.nodes.new('ShaderNodeVertexColor')
        n.layer_name = 'Couleur'
        m.node_tree.links.new(n.outputs['Color'], p.inputs['Base Color'])
    m.diffuse_color = rgba
    return m


# ---------- Objets ----------

def objet(nom, sommets, faces, matieres, indices=None, lisse=None, parent=None):
    """Crée un objet. « lisse » : angle en degrés sous lequel les arêtes sont adoucies."""
    me = bpy.data.meshes.new(nom)
    me.from_pydata([tuple(map(float, s)) for s in sommets], [], faces)
    for m in (matieres if isinstance(matieres, (list, tuple)) else [matieres]):
        me.materials.append(m)
    if indices is not None:
        me.polygons.foreach_set('material_index', indices)
    ob = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(ob)
    if lisse is not None:
        adoucir(ob, lisse)
    ob.parent = parent
    return ob


def depuis_bmesh(nom, bm, mat, lisse=35):
    me = bpy.data.meshes.new(nom)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new(nom, me)
    bpy.context.scene.collection.objects.link(ob)
    adoucir(ob, lisse)
    return ob


def adoucir(ob, angle=35):
    """Low poly : on garde des facettes nettes, quel que soit l'angle demandé."""
    ob.data.polygons.foreach_set('use_smooth', [False] * len(ob.data.polygons))


def normales(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()


def boite(mat, taille, centre, rotation=(0, 0, 0), biseau=0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=Vector(taille), verts=bm.verts)
    ob = depuis_bmesh('boite', bm, mat, 50)
    ob.location, ob.rotation_euler = centre, rotation
    return ob


COTES_MAX = 10      # côtés d'un cylindre


def tube(mat, a, b, rayon, cotes=8, rayon2=None):
    """Cylindre (ou cône) tendu entre deux points."""
    a, b = Vector(a), Vector(b)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=min(cotes, COTES_MAX if rayon > .15 else 6), radius1=rayon,
                          radius2=rayon if rayon2 is None else rayon2, depth=(b - a).length)
    ob = depuis_bmesh('tube', bm, mat, 40)
    ob.location = (a + b) / 2
    ob.rotation_euler = (b - a).to_track_quat('Z', 'Y').to_euler()
    return ob


def sphere(mat, centre, rayons, u=8, v=5):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=min(u, 8), v_segments=min(v, 5), radius=1)
    bmesh.ops.scale(bm, vec=Vector(rayons), verts=bm.verts)
    ob = depuis_bmesh('sphere', bm, mat, 80)
    ob.location = centre
    return ob


def tore(mat, centre, rayon, epaisseur, rotation=(0, 0, 0), n=10, k=4):
    n, k = min(n, 10), min(k, 4)
    s, f = [], []
    for i in range(n):
        a = 2 * math.pi * i / n
        for j in range(k):
            b = 2 * math.pi * j / k
            r = rayon + epaisseur * math.cos(b)
            s.append((r * math.cos(a), r * math.sin(a), epaisseur * math.sin(b)))
            f.append((i * k + j, (i + 1) % n * k + j, (i + 1) % n * k + (j + 1) % k, i * k + (j + 1) % k))
    ob = objet('tore', s, f, mat, lisse=80)
    ob.location, ob.rotation_euler = centre, rotation
    return ob


def revolution(profil, mats, indices, n=12, lisse=35):
    """Fait tourner un profil fermé [(rayon, y)] autour de l'axe Y : pneus, jantes..."""
    k, s, f, ids = len(profil), [], [], []
    for i in range(n):
        a = 2 * math.pi * i / n
        s += [(r * math.cos(a), y, r * math.sin(a)) for r, y in profil]
        for j in range(k):
            f.append((i * k + j, i * k + (j + 1) % k, (i + 1) % n * k + (j + 1) % k, (i + 1) % n * k + j))
            ids.append(indices[j])
    ob = objet('revolution', s, f, mats, ids)
    normales(ob)
    adoucir(ob, lisse)
    return ob


def texte(mat, contenu, taille, centre, rotation, epaisseur=.01):
    c = bpy.data.curves.new('texte', 'FONT')
    c.body, c.size, c.extrude, c.resolution_u = contenu, taille, epaisseur, 1
    c.align_x, c.align_y = 'CENTER', 'CENTER'
    ob = bpy.data.objects.new('texte', c)
    bpy.context.scene.collection.objects.link(ob)
    ob.location, ob.rotation_euler = centre, rotation
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    me.materials.clear()
    me.materials.append(mat)
    res = bpy.data.objects.new('texte', me)
    res.matrix_world = ob.matrix_world.copy()
    bpy.context.scene.collection.objects.link(res)
    bpy.data.objects.remove(ob)
    return res


def appliquer_modificateurs(ob):
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    ob.modifiers.clear()
    ob.data = me


def fusionner(nom, objets, origine=(0, 0, 0), parent=None):
    """Réunit des objets en un seul, dont le point de pivot est « origine »."""
    bpy.context.view_layer.update()
    mats, bm = [], bmesh.new()
    for ob in objets:
        me = ob.data.copy()
        me.transform(ob.matrix_world)
        if ob.matrix_world.determinant() < 0:
            me.flip_normals()
        table = []
        for m in ob.data.materials:
            if m not in mats:
                mats.append(m)
            table.append(mats.index(m))
        for p in me.polygons:
            p.material_index = table[p.material_index] if table else 0
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
    bmesh.ops.translate(bm, verts=bm.verts, vec=-Vector(origine))
    res = bpy.data.meshes.new(nom)
    bm.to_mesh(res)
    bm.free()
    for m in mats:
        res.materials.append(m)
    for ob in objets:
        bpy.data.objects.remove(ob)
    ob = bpy.data.objects.new(nom, res)
    bpy.context.scene.collection.objects.link(ob)
    ob.location = origine
    ob.parent = parent
    return ob


def vide(nom, position=(0, 0, 0), parent=None):
    ob = bpy.data.objects.new(nom, None)
    ob.empty_display_size = .2
    ob.location = position
    ob.parent = parent
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---------- Enregistrement ----------

def exporter_glb(chemin):
    os.makedirs(os.path.dirname(chemin), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=chemin, export_format='GLB', export_yup=True,
                              export_extras=True, export_animations=False,
                              export_cameras=False, export_lights=False, export_texcoords=False,
                              export_vertex_color='ACTIVE', export_apply=False)


def enregistrer(categorie, nom):
    """Écrit blender/<categorie>/<nom>.blend puis modeles/<categorie>/<nom>.glb"""
    dossier = os.path.join(RACINE, 'blender', categorie)
    os.makedirs(dossier, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(dossier, nom + '.blend'), compress=True)
    exporter_glb(os.path.join(RACINE, 'modeles', categorie, nom + '.glb'))

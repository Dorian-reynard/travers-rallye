"""Réexporte vers le jeu un fichier .blend modifié à la main :

    blender -b blender/voitures/lynx.blend --python blender/exporter.py
"""
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from commun import RACINE, exporter_glb

dossier, fichier = os.path.split(bpy.data.filepath)
destination = os.path.join(RACINE, 'modeles', os.path.basename(dossier), fichier.replace('.blend', '.glb'))
exporter_glb(destination)
print('Exporté :', destination)

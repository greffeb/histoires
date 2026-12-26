# Histoires

Bibliothèque de livres illustrés photographiés par vos soins, installable sur téléphone et utilisable hors ligne. Site statique, sans compilation.

## Mise en ligne sur GitHub Pages

1. Créer un dépôt vide `pocket-stories`.
2. Depuis ce dossier :

       git init -b main
       git add .
       git commit -m "Histoires"
       git remote add origin git@github.com:greffeb/pocket-stories.git
       git push -u origin main

3. Dans Settings > Pages, choisir la branche `main`, dossier `/ (root)`.
4. Ouvrir https://greffeb.github.io/pocket-stories/ dans Chrome sur le téléphone, puis « Ajouter à l'écran d'accueil ».

Essai local : `python3 -m http.server`, puis http://localhost:8000

## Fichiers

- `app.js` : accueil, lecture, ajout de livres, sauvegarde
- `moteur.js` : mise en page des photos, dans un Web Worker (voir plus bas)
- `sw.js` : fonctionnement hors ligne
- `outils/` : OpenCV.js, ONNX Runtime et les modèles, exécutés sur le téléphone (55 Mo, téléchargés une fois)

Les livres photographiés sont stockés dans IndexedDB, sur l'appareil seulement. Ne pas ajouter de sauvegarde `.livres` à ce dépôt.

## Le moteur, étape par étape

1. **Livre** : GrabCut sépare le livre de la table, quatre droites RANSAC donnent les bords, un comparateur de couleurs rogne la table restante.
2. **Sens** : la page est tournée jusqu'à ce que son texte se lise.
3. **Redressement** : perspective, puis courbure du papier d'après les bords haut et bas, page par page. Balance des blancs et ombres ensuite.
4. **Texte** : PP-OCRv5, chaque ligne est déroulée le long de sa courbe et lue deux fois.
5. **Image** : YOLOX repère les personnages, un optimiseur choisit le cadre proche du carré qui les garde entiers, sans texte ni pliure. Deux écrans si le texte est long.

Le service worker ajoute les en-têtes COOP et COEP pour permettre le calcul sur plusieurs cœurs, ce que GitHub Pages ne propose pas.

## Licences

Outils et modèles : voir `outils/LICENCES.md`. Police Andika : SIL Open Font License.

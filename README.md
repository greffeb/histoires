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

Essai local : `python3 -m http.server`, puis http://localhost:8000. Le scanner ne marche qu'en HTTPS ou sur `localhost`.

Tests : `node --test`

## Fichiers

- `app.js` : accueil, scanner, lecture, sauvegarde
- `moteur.js` : mise en page des photos, dans un Web Worker (voir plus bas)
- `sw.js` : fonctionnement hors ligne
- `outils/` : OpenCV.js, ONNX Runtime et les modèles, exécutés sur le téléphone (58 Mo, téléchargés une fois)
- `test.mjs` : corrections du texte et déplacement de l'illustration

Les livres photographiés sont stockés dans IndexedDB, sur l'appareil seulement. Ne pas ajouter de sauvegarde `.livres` à ce dépôt.

## Scanner, lire

- **Scanner** : le contour affiché sur la caméra vient de la même fonction que le découpage final. Chaque photo est rangée dès la prise ; la mise en forme se fait ensuite et reprend toute seule si l'appli a été fermée.
- **Lire** : l'illustration est cadrée sur les personnages. Maintenir la barre du bas et glisser fait défiler les pages. Avec « Animer les images », en bas de l'accueil, elle part de la page entière et approche du cadrage le temps d'une lecture calme, en 20 secondes au moins et sans dépasser 22 pixels par seconde.

## Le moteur, étape par étape

1. **Livre** : GrabCut sépare le livre de la table, quatre droites RANSAC donnent les bords, un comparateur de couleurs rogne la table restante.
2. **Sens** : la page est tournée jusqu'à ce que son texte se lise.
3. **Redressement** : perspective, puis courbure du papier d'après les bords haut et bas, page par page. Balance des blancs et ombres ensuite.
4. **Texte** : PP-OCRv5 repère les lignes, PP-OCRv6 les lit. Chaque ligne est déroulée le long de sa courbe et lue deux fois, une troisième en cas de doute.
5. **Image** : YOLOX repère les personnages, un optimiseur choisit le cadre proche du carré qui les garde entiers, sans texte ni pliure. Deux écrans si les deux pages ont chacune une image parlante, ou si le texte est très long.

Le service worker ajoute les en-têtes COOP et COEP pour permettre le calcul sur plusieurs cœurs, ce que GitHub Pages ne propose pas.

## Licences

Outils et modèles : voir `outils/LICENCES.md`. Police Andika : SIL Open Font License.

# Histoires

Bibliothèque d'histoires illustrées, installable sur téléphone et utilisable hors ligne. Site statique, sans compilation.

## Mise en ligne sur GitHub Pages

1. Créer un dépôt vide `histoires`.
2. Depuis ce dossier :

       git init -b main
       git add .
       git commit -m "Histoires"
       git remote add origin git@github.com:greffeb/histoires.git
       git push -u origin main

3. Dans Settings > Pages, choisir la branche `main`, dossier `/ (root)`.
4. Ouvrir https://greffeb.github.io/histoires/ dans Chrome sur le téléphone, puis « Ajouter à l'écran d'accueil ».

Essai local : `python3 -m http.server`, puis http://localhost:8000

## Fichiers

- `app.js` : accueil, lecture, ajout de livres, sauvegarde
- `scan.js` : détection de page, redressement, nettoyage, lecture du texte, découpe de l'illustration
- `sw.js` : fonctionnement hors ligne
- `livres/livres.json` et `livres/<id>/` : albums libres
- `outils/` : OpenCV.js et Tesseract.js, exécutés sur le téléphone

Les livres photographiés sont stockés dans IndexedDB, sur l'appareil seulement. Ne pas ajouter de sauvegarde `.livres` à ce dépôt.

## Licences

Albums : African Storybook, CC BY 4.0, sauf « Écoute » en CC BY-NC 4.0. Auteurs, illustrateurs et traducteurs sont crédités à la fin de chaque histoire.
Adaptations : coquilles corrigées dans certains textes, une page sans illustration retirée dans « Reviens, chat ! ».
OpenCV.js et Tesseract.js : Apache 2.0. Police Andika : SIL Open Font License.

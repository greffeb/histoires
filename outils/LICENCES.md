# Outils embarqués

| Fichier | Origine | Licence |
|---|---|---|
| `opencv.js` | OpenCV, paquet `@techstark/opencv-js` | Apache 2.0 |
| `ort*` | ONNX Runtime Web, Microsoft | MIT |
| `texte-zones.onnx` | PP-OCRv5 mobile (détection), PaddleOCR | Apache 2.0 |
| `texte-lecture-v6.onnx`, `lettres-v6.txt` | PP-OCRv6 small (lecture), PaddleOCR | Apache 2.0 |
| `personnages.onnx` | YOLOX-s, Megvii | Apache 2.0 |
| `sujet.onnx` | U²-Net (version légère), Xuebin Qin et al. | Apache 2.0 |
| `mots.txt.gz` | `an-array-of-french-words` | MIT |

Modifications : poids des modèles convertis en demi-précision, reconvertis au chargement ; dernière couche de PP-OCRv6 réduite aux lettres du français. Texte Apache 2.0 : `LICENCE-Apache-2.0.txt`.

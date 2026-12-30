<div align="center">

<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="" height="46" align="middle">
  </picture>
  &nbsp;Rain Radar
</h1>

### Votre radar pluie et orages en une seule web app. Sans pub, multiplateforme.

[![CI](https://github.com/hleroy/rainradar/actions/workflows/ci.yml/badge.svg)](https://github.com/hleroy/rainradar/actions/workflows/ci.yml)
[![Couverture ≥85%](https://img.shields.io/badge/couverture-%E2%89%A585%25-brightgreen)](#-tests)
[![PWA](https://img.shields.io/badge/PWA-installable-5a0fc8)](#)
[![Licence AGPL v3](https://img.shields.io/badge/licence-AGPL--3.0-blue.svg)](LICENSE)
[![Pour la France](https://img.shields.io/badge/%F0%9F%87%AB%F0%9F%87%B7-France-005bbb)](#)

<br>

<img src="docs/screenshot.png" alt="Rain Radar sur smartphone" width="300">

<br>

👉 **[rainradar.hleroy.com](https://rainradar.hleroy.com)**

</div>

---

**Rain Radar** affiche en direct la **pluie** et les **orages** sur toute la France,
sur une carte OpenStreetMap. Rejouez les dernières heures, remontez jusqu'à
**90 jours** en arrière, partagez une courte vidéo de la situation — le tout
**gratuitement**, **sans publicité ni pistage**, et **installable** comme une vraie
application sur votre téléphone.

## ✨ Fonctionnalités

- 🌧️ **Radar de précipitations en direct** — animation des ~2 dernières heures, mise à jour en continu.
- 🔮 **Prévision de pluie à 1 heure** — la frise continue au-delà de la dernière mesure avec la prévision immédiate de Météo-France (PIAF), toujours signalée comme une prévision ; désactivable dans les réglages (source radar Météo-France uniquement).
- ⚡ **Foudre en temps réel** — impacts live et historiques (réseau [Blitzortung](https://www.blitzortung.org)), colorés par ancienneté.
- 🕰️ **Archive de 90 jours** — revenez à n'importe quelle date et heure passée avec le sélecteur.
- 🎬 **Export vidéo** — générez un court clip MP4 de la situation et partagez-le (WhatsApp, Signal…).
- 🔔 **Alertes orage** — soyez notifié quand la foudre frappe à moins de 30 ou 10 km d'un point de votre choix, **même application fermée** (notifications push, sur les navigateurs et appareils compatibles — sur iPhone/iPad, installez d'abord l'app). À titre informatif, ce n'est pas une alerte de sécurité.
- 👆 **Zoom à une main** — double-tapez puis, sans relever le doigt, glissez vers le bas pour zoomer, vers le haut pour dézoomer (comme sur Google Maps).
- 📲 **Installable (PWA)** — ajoutez-la à votre écran d'accueil ; elle se lance comme une app et démarre même hors-ligne. L'application le propose elle-même, discrètement, à partir du deuxième jour d'utilisation.
- 🔒 **Sans pub, sans pistage** — aucune publicité, aucun tracker, aucun compte.
- 🌍 **Bilingue** — interface en français et en anglais.

## 🛡️ Confidentialité

Pas de pub, pas de cookies, pas de compte, pas de mouchard. Votre navigateur ne
contacte **jamais** directement les fournisseurs de données : les tuiles radar sont
archivées et servies par notre propre serveur, et la foudre arrive via un flux
temps réel maison.

## 🧰 Sous le capot

- **Backend** — Django 6 (vues async) + PostgreSQL + Redis
- **Frontend** — JavaScript vanilla + [Leaflet](https://leafletjs.com) + [MapLibre](https://maplibre.org), sans build ni bundler
- **Données** — [RainViewer](https://www.rainviewer.com) & [Météo-France](https://meteofrance.fr) (radar, source au choix ; prévision PIAF) & [Blitzortung.org](https://www.blitzortung.org) (foudre)

<details>
<summary>🚀 Démarrage rapide (développeurs)</summary>

```bash
docker compose -f docker-compose.local.yml up --build
# puis ouvrir http://localhost:8000
```

Architecture, déploiement, configuration et conventions sont décrits dans
[`CLAUDE.md`](CLAUDE.md) et la conception détaillée dans
[`specs/rain-lightning-radar-design.md`](specs/rain-lightning-radar-design.md).

</details>

## 🧪 Tests

Suite **dockerisée** (pytest + couverture ≥ 85 % sur `radar/`, ruff) :

```bash
just pytest
```

## 📜 Attribution & licence

- **Radar** : [RainViewer](https://www.rainviewer.com) · [Météo-France](https://meteofrance.fr) (Licence Ouverte 2.0, quand cette source est active) · **Prévision** : [Météo-France](https://meteofrance.fr) PIAF (Licence Ouverte 2.0, avec l'heure de mise à jour) · **Fond de carte** : [OpenFreeMap](https://openfreemap.org) © [OpenMapTiles](https://www.openmaptiles.org) © [OpenStreetMap](https://www.openstreetmap.org/copyright) · **Départements** : [IGN Admin Express](https://www.data.gouv.fr/datasets/contours-administratifs/) via data.gouv.fr (ODbL) · **Foudre** : [Blitzortung.org](https://www.blitzortung.org) et contributeurs (usage **non commercial**)
- Ces crédits sont obligatoires : une ligne courte reste affichée sur la carte et ouvre les crédits complets, dans « À propos ».

Projet sous licence **[GNU AGPL-3.0-or-later](LICENSE)**.

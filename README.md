# Brawl Lookup

Un petit site qui fait une seule chose : tu entres n'importe quel tag
Brawl Stars, et il affiche le profil de ce joueur en direct (trophées,
meilleurs brawlers, derniers combats). Contrairement à **ZTH Stats**
(qui ne suit que 3 joueurs fixes), ici n'importe qui peut chercher
n'importe quel tag.

## Comment ça marche

- `site/` — la page (HTML/CSS/JS), hébergée gratuitement sur GitHub
  Pages. C'est ce que les visiteurs voient.
- `worker/` — un petit "Cloudflare Worker" (serveur gratuit, sans
  machine à gérer) qui reçoit la demande du site, va chercher les
  infos sur l'API officielle de Brawl Stars, et les renvoie. C'est lui
  qui garde la clé API en sécurité (elle ne doit jamais apparaître
  dans le code du site, sinon n'importe qui pourrait la voler).

Le site ne peut pas parler directement à l'API Brawl Stars (ni par
sécurité pour la clé, ni parce que l'API de Supercell est restreinte à
une IP précise). Le Worker sert d'intermédiaire.

## Mise en place (à faire une seule fois)

### 1. Créer un compte Cloudflare (gratuit)

Va sur https://dash.cloudflare.com/sign-up et crée un compte gratuit.
Pas besoin de carte bancaire, le tier gratuit suffit largement.

### 2. Installer les outils et se connecter

Depuis le dossier du projet, ouvre un terminal (PowerShell) et tape :

```
1.  cd worker
2.  npm install
3.  npx wrangler login
```

L'étape 3 ouvre ton navigateur pour te connecter à ton compte
Cloudflare — autorise l'accès, puis reviens au terminal.

### 3. Donner ta clé API Brawl Stars au Worker

Tu as déjà une clé API Brawl Stars pour ZTH Stats (celle enregistrée
dans les secrets GitHub du projet `zth`). Tu peux réutiliser la même
ici :

```
1.  npx wrangler secret put BS_API_KEY
```

Ça te demande de coller la clé, puis d'appuyer sur Entrée. Elle reste
stockée côté Cloudflare, jamais visible publiquement.

### 4. Déployer le Worker

```
1.  npx wrangler deploy
```

À la fin, le terminal affiche une ligne du genre :

```
https://bs-lookup.TON-SOUS-DOMAINE.workers.dev
```

**Copie cette adresse**, tu en as besoin juste après.

### 5. Relier le site au Worker

Ouvre `site/index.html`, et juste avant la ligne
`<script src="assets/app.js"></script>`, ajoute :

```html
<script>window.BS_WORKER_URL = 'https://bs-lookup.TON-SOUS-DOMAINE.workers.dev';</script>
```

(en remplaçant par l'adresse copiée à l'étape 4).

### 6. Mettre le site en ligne sur GitHub Pages

```
1.  cd ..
2.  git init
3.  git add -A
4.  git commit -m "Premier envoi"
5.  git remote add origin https://github.com/TON-COMPTE/bs-lookup.git
6.  git push -u origin main
```

Puis sur GitHub : **Settings → Pages → Build and deployment → Source**
→ choisis **GitHub Actions**. Le site se déploie automatiquement à
chaque `git push` grâce au fichier `.github/workflows/pages.yml` déjà
présent.

Ton site sera visible à une adresse du style
`https://TON-COMPTE.github.io/bs-lookup/`.

## Limites à connaître

- La clé API Brawl Stars a un quota de requêtes (largement suffisant
  pour un usage perso/amis, mais pas pour un site à fort trafic).
- Les tags doivent être ceux de vrais comptes existants ; un tag
  inexistant ou mal tapé affiche un message d'erreur clair.

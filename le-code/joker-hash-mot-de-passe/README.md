# Le Code — SHA-256 est trop rapide pour tes mots de passe (JavaScript)

SHA-256 n'est pas cassé. Pour stocker des mots de passe, son défaut, c'est sa **vitesse** : l'attaquant qui récupère la
base devine, hache, compare, des milliers de fois par seconde. Et sans sel, deux comptes au même mot de passe ont la
**même empreinte** : la base trahit qui le partage.

La correction (`mdp.js`, module `node:crypto`, aucune dépendance) : **scrypt**, un hachage lent exprès, avec un **sel
aléatoire par compte** et un coût réglable (OWASP : Argon2id d'abord, sinon scrypt N = 2^17, r = 8, p = 1).

```js
const sel = randomBytes(16);
const opts = { N: 2 ** 17,
  maxmem: 2 ** 28 };
const h = await scryptP(mdp,
  sel, 64, opts);
// en base : sel, h, N
const essai = await scryptP(
  saisie, sel, 64, opts);
const ok =
  timingSafeEqual(h, essai);
```

- `scryptP = promisify(scrypt)` : la version **asynchrone** ne bloque pas le serveur pendant le calcul ;
- les défauts de Node (N = 2^14, `maxmem` = 32 Mio) sont plus bas que la recommandation : N = 2^17 demande ≈ 128 Mio,
  il faut lever `maxmem`, sinon `ERR_CRYPTO_INVALID_SCRYPT_PARAMS` ;
- on stocke les paramètres avec l'empreinte (`scrypt$N$r$p$sel$clé`) pour pouvoir monter le coût plus tard
  (`aRehacher`, re-hachage au prochain login réussi) ;
- `timingSafeEqual` compare en temps constant.

## Lancer

```
npm test        # Node 18+, aucune dépendance — node --test (test.mjs)
node bench.mjs  # chiffres d'exemple de TA machine
```

## Ce que montrent les tests

1. SHA-256 sans sel : même mot de passe → même empreinte ;
2. scrypt + sels aléatoires : même mot de passe → empreintes différentes ;
3. `verifier` : bon mot de passe → `true`, un caractère de différence → `false` ;
4. format stocké : N = 131072, r = 8, p = 1, sel 16 octets, clé 64 octets ;
5. N = 2^17 sans lever `maxmem` → `ERR_CRYPTO_INVALID_SCRYPT_PARAMS` ;
6. `aRehacher` signale une empreinte faite au défaut de Node (N = 2^14) ;
7. version asynchrone : un minuteur continue de tourner pendant le calcul ; `scryptSync`, lui, bloque ;
8. un essai scrypt coûte au moins 1 000 fois un essai SHA-256 ;
9. `extrait-video.txt` est **lu et exécuté tel quel** (≤ 10 lignes, ≤ 32 caractères), puis muté : mauvaise saisie →
   `false`, ligne `maxmem` retirée → erreur.

## Exemple (`node bench.mjs`, Apple M2, Node 22, 1 cœur)

| | mesure |
|---|---|
| SHA-256, 100 000 essais | 0,04 à 0,08 s (moins d’un dixième de seconde) |
| scrypt N = 2^17, 1 essai | ≈ 0,3 s (médianes 0,27 à 0,29 s sur 4 passages), 128 Mio |
| scrypt, 100 000 essais | ≈ 7 à 8 h (7,5 à 8,1 h), **pour un seul compte** |

Ces chiffres dépendent de la machine. Un attaquant a des GPU : ils servent à comparer, pas à prédire.

## Limites

- **Ton serveur paie aussi** : chaque connexion coûte ≈ 0,3 s et 128 Mio. Vise moins d'une seconde par hachage sur ta
  machine, utilise la version asynchrone et limite les tentatives. Beaucoup de connexions simultanées : OWASP donne
  des réglages équivalents moins gourmands en mémoire (N = 2^15, p = 3 : 32 Mio).
- **Un mot de passe faible tombe quand même** : « 123456 » figure dans toutes les listes de mots de passe courants : il
  tombe dès les premiers essais, lent ou pas. La lenteur protège les bons mots de passe.
- Node 24.7 et plus intègre aussi `crypto.argon2()` (premier choix d'OWASP) ; ce dossier utilise scrypt, présent
  partout.

Sources : OWASP Password Storage Cheat Sheet ; documentation Node.js `crypto` ; NIST SP 800-63B-4 (consultées le
17/12/2026).

Licence MIT — La Gazette Tech.

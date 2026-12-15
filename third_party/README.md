# Dépendances corrigées

## `go-webview2` — copie de v1.0.22, une seule fonction modifiée

Branchée par le `replace` de `go.mod`. Source : `github.com/wailsapp/go-webview2`
v1.0.22 (celle que tire Wails v2.11.0), licence MIT (`go-webview2/LICENSE`).

**Seule modification** : `Chromium.Focus` (`pkg/edge/chromium.go`). L'original
passe l'échec de `MoveFocus` à `errorCallback`, qui appelle `os.Exit(1)`. Wails
appelle `Focus` à chaque `WM_SETFOCUS` de la fenêtre — en particulier au retour
du sélecteur de fichiers natif — et un `MoveFocus` refusé à cet instant fermait
PocketApp sans un message.

Constaté le 15 décembre 2026 sur le poste du magasin (2.6.1) : ajouter une photo
à une fiche produit fermait l'application, au navigateur rien. La pile, lue dans
`debug.log` : `edge.(*Chromium).errorCallback` ← `Focus` ← `Frontend.onFocus`.
La copie note l'erreur dans `debug.log` et continue.

**Non corrigé en amont** au 15 décembre 2026 : `Focus` est identique dans
go-webview2 v1.0.23, et `onFocus` dans Wails v2.17.3.

**En montant Wails** : comparer la version de go-webview2 qu'il demande à celle
d'ici ; si elle change, recopier la nouvelle et réappliquer ce seul changement,
ou retirer le `replace` si l'amont a corrigé `Focus`.

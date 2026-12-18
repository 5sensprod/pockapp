// backend/cmd/description-nettoyer/main.go
// ═════════════════════════════════════════════════════════════════════════════
// RÉDUIRE LES DESCRIPTIONS ALOURDIES PAR DES STYLES COPIÉS — SIMULATION PAR DÉFAUT
// ═════════════════════════════════════════════════════════════════════════════
// Constaté le 18 décembre 2026 sur la base du magasin : 28 fiches, toutes nées
// à l'import AppPos du 25 août, portent les variables `--tw-…` d'un site fait
// avec Tailwind, recopiées par un copier-coller. 13 dépassent les 20 000
// caractères du schéma et refusent TOUTE modification. Sans les styles, la
// plus lourde (110 131) retombe à 2 746.
//
//	go run ./backend/cmd/description-nettoyer
//	go run ./backend/cmd/description-nettoyer -sortie C:\temp\descriptions
//	go run ./backend/cmd/description-nettoyer -apply
//
// La règle est `backend/catalog/descriptionhtml`, copie Go de celle qui
// nettoie le collage dans l'éditeur (`frontend/lib/catalog/html-colle.ts`).
//
// Une fiche n'est écrite que si son TEXTE VISIBLE est inchangé, mot pour mot,
// et qu'elle tient sous la borne. Les fiches réécrites changent d'empreinte
// d'export : elles apparaîtront « modifiées » dans PocketSite, à ré-exporter.
package main

import (
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"

	"pocket-react/backend/catalog/descriptionhtml"
)

// Le plafond du champ `description` dans le schéma PocketBase.
const descriptionMax = 20000

func defaultPBDir() string {
	if l := os.Getenv("LOCALAPPDATA"); l != "" {
		return filepath.Join(l, "PocketReact", "pb_data")
	}
	return "pb_data"
}

type candidat struct {
	ID          string `db:"id"`
	Designation string `db:"designation"`
	Status      string `db:"status"`
	Description string `db:"description"`
}

func main() {
	var (
		pbDir  = flag.String("pb", defaultPBDir(), "répertoire `pb_data`")
		sortie = flag.String("sortie", "",
			"répertoire où écrire, par fiche, <id>-avant.html et <id>-apres.html "+
				"pour les comparer dans un navigateur")
		apply = flag.Bool("apply", false,
			"ÉCRIRE dans PocketBase. Sans ce drapeau, l'outil simule. "+
				"PocketApp doit être FERMÉ : une seconde connexion en écriture "+
				"casse l'atomicité sur laquelle repose le stock")
	)
	flag.Parse()
	log.SetFlags(0)

	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: *pbDir})
	if err := app.Bootstrap(); err != nil {
		log.Fatalf("ouverture de %q : %v\n\nPocketApp est-il fermé ?", *pbDir, err)
	}

	// Les fiches aux styles Tailwind, ET toute fiche au-delà de la borne : une
	// autre cause de dépassement doit au moins être vue.
	var candidats []candidat
	err := app.Dao().DB().
		NewQuery(`SELECT id, designation, status, description FROM products
			WHERE description LIKE {:tw} OR length(description) > {:max}
			ORDER BY length(description) DESC`).
		Bind(dbx.Params{"tw": "%--tw-%", "max": descriptionMax}).
		All(&candidats)
	if err != nil {
		log.Fatalf("lecture des fiches : %v", err)
	}

	if *sortie != "" {
		if err := os.MkdirAll(*sortie, 0o755); err != nil {
			log.Fatalf("%v", err)
		}
	}

	mode := "SIMULATION (rien n'est écrit — ajouter -apply)"
	if *apply {
		mode = "ÉCRITURE"
	}
	fmt.Printf("Base : %s\nMode : %s\n%d fiche(s) candidate(s)\n\n", *pbDir, mode, len(candidats))
	fmt.Printf("%-15s %-9s %8s → %6s  %s\n", "id", "statut", "avant", "après", "désignation")

	var aEcrire, ecrites, refusees int
	for _, c := range candidats {
		propre, err := descriptionhtml.Nettoyer(c.Description)
		verdict := ""
		switch {
		case err != nil:
			verdict = "REFUSÉE : " + err.Error()
		default:
			avant, _ := descriptionhtml.TexteVisible(c.Description)
			apres, _ := descriptionhtml.TexteVisible(propre)
			switch {
			case avant != apres:
				verdict = "REFUSÉE : le texte visible changerait"
			case len([]rune(propre)) > descriptionMax:
				verdict = "REFUSÉE : encore au-delà de la borne"
			case propre == c.Description:
				verdict = "inchangée"
			}
		}

		fmt.Printf("%-15s %-9s %8d → %6d  %s",
			c.ID, c.Status, len([]rune(c.Description)), len([]rune(propre)), c.Designation)
		if verdict != "" {
			fmt.Printf("   [%s]", verdict)
		}
		fmt.Println()

		if *sortie != "" {
			ecrire(filepath.Join(*sortie, c.ID+"-avant.html"), c.Designation, c.Description)
			ecrire(filepath.Join(*sortie, c.ID+"-apres.html"), c.Designation, propre)
		}

		if verdict != "" {
			if strings.HasPrefix(verdict, "REFUSÉE") {
				refusees++
			}
			continue
		}
		aEcrire++
		if !*apply {
			continue
		}
		record, err := app.Dao().FindRecordById("products", c.ID)
		if err != nil {
			fmt.Printf("    ÉCHEC lecture : %v\n", err)
			continue
		}
		record.Set("description", propre)
		if err := app.Dao().SaveRecord(record); err != nil {
			fmt.Printf("    ÉCHEC écriture : %v\n", err)
			continue
		}
		ecrites++
	}

	// Codes de sortie, lus par `reparer-descriptions.bat` : 0 tout va bien,
	// 2 une fiche au moins est refusée, 3 une écriture a échoué.
	fmt.Println()
	if *apply {
		fmt.Printf("%d fiche(s) réécrite(s) sur %d, %d refusée(s).\n", ecrites, aEcrire, refusees)
		fmt.Println("Elles sont « modifiées » pour le site : les ré-exporter depuis PocketSite.")
		if ecrites != aEcrire {
			os.Exit(3)
		}
	} else {
		fmt.Printf("%d fiche(s) seraient réécrites, %d refusée(s).\n", aEcrire, refusees)
	}
	if refusees > 0 {
		os.Exit(2)
	}
}

func ecrire(chemin, titre, corps string) {
	page := "<!doctype html><meta charset=\"utf-8\"><title>" + titre + "</title>" +
		"<body style=\"max-width:800px;margin:2em auto;font-family:sans-serif\">" + corps
	if err := os.WriteFile(chemin, []byte(page), 0o644); err != nil {
		log.Printf("écriture de %s : %v", chemin, err)
	}
}

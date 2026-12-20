"""
Bot Bomb Party : trouve un mot qui contient la syllabe donnée.

Utilisation :
    python bot_bombparty.py            -> mode console (tu tapes la syllabe)
    python bot_bombparty.py --taper    -> le bot écrit le mot à ta place (pyautogui)
"""
import json
import os
import random
import sys
import urllib.request
import time
import unicodedata

FICHIER_DICO = "mots.txt"
URL_DICO = "https://cdn.jsdelivr.net/npm/an-array-of-french-words/index.json"
ALPHABET = set("abcdefghijklmnopqrstuvwxyz")


def sans_accents(mot):
    """'éléphant' -> 'elephant' (Bomb Party ignore les accents)."""
    mot = unicodedata.normalize("NFD", mot)
    return "".join(c for c in mot if unicodedata.category(c) != "Mn")


def telecharger_dico(chemin):
    """Télécharge la liste de mots français si le fichier n'existe pas encore."""
    print("Téléchargement du dictionnaire...")
    with urllib.request.urlopen(URL_DICO) as reponse:
        mots = json.load(reponse)
    with open(chemin, "w", encoding="utf-8") as f:
        f.write("\n".join(mots))


def charger_dico(chemin):
    """Lit le dictionnaire et garde seulement les mots simples (lettres a-z)."""
    if not os.path.exists(chemin):
        telecharger_dico(chemin)
    mots = set()
    with open(chemin, encoding="utf-8") as f:
        for ligne in f:
            mot = sans_accents(ligne.strip().lower())
            if mot.isalpha() and mot.isascii():
                mots.add(mot)
    return list(mots)


def construire_index(mots):
    """Index : syllabe de 2 ou 3 lettres -> liste des mots qui la contiennent.
    On le calcule une seule fois au départ pour répondre instantanément."""
    index = {}
    for mot in mots:
        deja_vues = set()
        for taille in (2, 3):
            for i in range(len(mot) - taille + 1):
                syl = mot[i:i + taille]
                if syl not in deja_vues:
                    deja_vues.add(syl)
                    index.setdefault(syl, []).append(mot)
    return index


def choisir_mot(syllabe, index, mots_utilises, lettres_restantes):
    """Choisit le mot qui couvre le plus de lettres encore manquantes
    (bonus de vie dans Bomb Party quand on a utilisé tout l'alphabet)."""
    candidats = [m for m in index.get(syllabe, []) if m not in mots_utilises]
    if not candidats:
        return None
    random.shuffle(candidats)
    return max(candidats[:500], key=lambda m: len(set(m) & lettres_restantes))


def main():
    print("Chargement du dictionnaire...")
    mots = charger_dico(FICHIER_DICO)
    index = construire_index(mots)
    print(f"{len(mots)} mots chargés, {len(index)} syllabes indexées.")

    mode_taper = "--taper" in sys.argv
    if mode_taper:
        import pyautogui

    mots_utilises = set()
    lettres_restantes = set(ALPHABET)

    while True:
        syllabe = sans_accents(input("\nSyllabe (q pour quitter) : ").strip().lower())
        if syllabe == "q":
            break

        mot = choisir_mot(syllabe, index, mots_utilises, lettres_restantes)
        if mot is None:
            print("Aucun mot trouvé.")
            continue

        mots_utilises.add(mot)
        lettres_restantes -= set(mot)
        if not lettres_restantes:
            print("Alphabet complet : +1 vie !")
            lettres_restantes = set(ALPHABET)

        print(f"-> {mot}")
        if mode_taper:
            print("Clique dans le champ du jeu, j'écris dans 2 secondes...")
            time.sleep(2)
            pyautogui.write(mot, interval=0.05)
            pyautogui.press("enter")


if __name__ == "__main__":
    main()

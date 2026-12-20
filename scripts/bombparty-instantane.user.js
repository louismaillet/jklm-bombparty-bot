// ==UserScript==
// @name         Bot Bomb Party (projet scolaire)
// @namespace    https://github.com/louismaillet/jklm-bombparty-bot
// @version      1.6
// @description  Lit la syllabe, trouve un mot dans le dictionnaire et le joue automatiquement
// @match        *://*.jklm.fun/games/bombparty
// @match        *://*.jklm.fun/games/bombparty/*
// @match        *://*.jklm.fun/games/bombparty?*
// @homepageURL  https://github.com/louismaillet/jklm-bombparty-bot
// @downloadURL  https://raw.githubusercontent.com/louismaillet/jklm-bombparty-bot/main/scripts/bombparty-instantane.user.js
// @updateURL    https://raw.githubusercontent.com/louismaillet/jklm-bombparty-bot/main/scripts/bombparty-instantane.user.js
// @grant        GM_xmlhttpRequest
// @connect      cdn.jsdelivr.net
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const URL_DICO = "https://cdn.jsdelivr.net/npm/an-array-of-french-words/index.json";
  // Liste des 50 000 mots français les plus utilisés (pour garder des mots réels et courants)
  const URL_FREQ = "https://cdn.jsdelivr.net/gh/hermitdave/FrequencyWords@master/content/2018/fr/fr_50k.txt";
  let courants = new Set();
  const ALPHABET = "abcdefghijklmnopqrstuvwxyz";

  let index = null;                  // syllabe -> liste de mots
  const motsUtilises = new Set();    // mots déjà joués dans la partie
  let lettresRestantes = new Set(ALPHABET);
  let enTrain = false;               // évite de jouer deux fois en même temps
  let actif = true;                  // touche F2 pour mettre en pause

  // ---------- 1. Dictionnaire ----------
  const sansAccents = (m) => m.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  function construireIndex(liste) {
    const idx = new Map();
    for (const brut of liste) {
      const mot = sansAccents(brut.toLowerCase());
      if (!/^[a-z]+$/.test(mot)) continue;
      const vues = new Set();
      for (const t of [2, 3]) {
        for (let i = 0; i + t <= mot.length; i++) {
          const syl = mot.slice(i, i + t);
          if (vues.has(syl)) continue;
          vues.add(syl);
          if (!idx.has(syl)) idx.set(syl, []);
          idx.get(syl).push(mot);
        }
      }
    }
    return idx;
  }

  const telecharger = (url) => new Promise((ok, ko) =>
    GM_xmlhttpRequest({ method: "GET", url, onload: (r) => ok(r.responseText), onerror: ko }));

  async function chargerDico() {
    afficher("Chargement du dictionnaire...");
    try {
      const [dico, freq] = await Promise.all([telecharger(URL_DICO), telecharger(URL_FREQ)]);
      index = construireIndex(JSON.parse(dico));
      // Un mot est "courant" s'il est dans la liste de fréquence ET dans le dictionnaire
      const tous = new Set([].concat(...index.values()));
      for (const ligne of freq.split("\n")) {
        const mot = sansAccents(ligne.split(" ")[0].toLowerCase());
        if (tous.has(mot)) courants.add(mot);
      }
      afficher(`Bot prêt (${courants.size} mots courants). F2 = pause`);
    } catch (e) {
      afficher("Erreur : dictionnaire non chargé");
    }
  }

  // ---------- 2. Choix du mot ----------
  // Formes de verbes rares que le dictionnaire de jklm refuse souvent
  const FIN_RARE = /(assent|assiez|assions|asses|ussent|ussiez|ussions|issiez|issions|erions|eriez|eraient|iraient|irions|iriez|ames|ates|imes|ites)$/;

  // Mots refusés par le jeu : gardés en mémoire d'une partie à l'autre
  const refuses = new Set(JSON.parse(localStorage.getItem("botRefuses") || "[]"));
  function noterRefus(mot) {
    refuses.add(mot);
    localStorage.setItem("botRefuses", JSON.stringify([...refuses]));
  }

  // tailleMax : 16 lettres au premier essai, 10 en secours
  function choisirMot(syllabe, essaisRates, tailleMax) {
    const tousMots = index.get(syllabe) || [];
    // D'abord les mots courants ; si aucun, on prend le grand dictionnaire
    let base = tousMots.filter((m) => courants.has(m));
    if (!base.some((m) => !motsUtilises.has(m) && !essaisRates.has(m) && !refuses.has(m))) base = tousMots;
    const candidats = base.filter(
      (m) => m.length >= 3 && m.length <= tailleMax && !FIN_RARE.test(m) &&
             !refuses.has(m) && !motsUtilises.has(m) && !essaisRates.has(m)
    );
    if (!candidats.length) return null;
    // On garde les 60 plus longs, puis celui qui couvre le plus de lettres manquantes
    const longs = candidats.sort((a, b) => b.length - a.length).slice(0, 60);
    let meilleur = longs[0], score = -1;
    for (const m of longs) {
      const s = new Set([...m].filter((c) => lettresRestantes.has(c))).size + Math.random() * 2;
      if (s > score) { score = s; meilleur = m; }
    }
    return meilleur;
  }

  // ---------- 3. Écriture dans le jeu ----------
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  // Écrit le mot d'un coup et le valide tout de suite
  function ecrire(input, mot) {
    input.focus();
    input.value = mot;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const form = input.closest("form");
    if (form && form.requestSubmit) form.requestSubmit();
    else input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
  }

  // C'est notre tour quand la zone .selfTurn et la zone .round ne sont pas cachées
  const estMonTour = (zone) =>
    zone && !zone.hidden && !zone.closest(".round")?.hidden;

  // ---------- 4. Boucle principale ----------
  async function jouerTour() {
    const zoneTour = document.querySelector(".selfTurn");
    if (!actif || !index || enTrain || !estMonTour(zoneTour)) return;

    const syllabe = sansAccents((document.querySelector(".syllable")?.textContent || "").trim().toLowerCase());
    const input = zoneTour.querySelector("input");
    if (!syllabe || !input) return;

    enTrain = true;
    const essaisRates = new Set();
    
    // Tant que c'est notre tour avec la même syllabe, on essaie des mots
    while (estMonTour(zoneTour) && essaisRates.size < 5) {
      const syl = sansAccents((document.querySelector(".syllable")?.textContent || "").trim().toLowerCase());
      if (syl !== syllabe) break;
      const premierEssai = essaisRates.size === 0;
      // 1er essai : mot long tapé en 2 à 3 s. Ensuite : mot plus court tapé vite
      const mot = choisirMot(syllabe, essaisRates, premierEssai ? 16 : 10) ||
                  choisirMot(syllabe, essaisRates, 30);
      if (!mot) { afficher(`Aucun mot pour "${syllabe}"`); break; }

      afficher(`${syllabe} -> ${mot}`);
      ecrire(input, mot);
      // On attend la réponse du jeu (600 ms max), on repart dès que le tour change
      const syl0 = document.querySelector(".syllable")?.textContent;
      for (let t = 0; t < 30 && estMonTour(zoneTour) && document.querySelector(".syllable")?.textContent === syl0 && input.value === ""; t++) await pause(20);
      await pause(20);

      if (!estMonTour(zoneTour) || document.querySelector(".syllable")?.textContent.trim().toLowerCase() !== syllabe) {
        // Le tour est passé : mot accepté
        motsUtilises.add(mot);
        [...mot].forEach((c) => lettresRestantes.delete(c));
        if (lettresRestantes.size === 0) lettresRestantes = new Set(ALPHABET);
        break;
      }
      essaisRates.add(mot); // mot refusé par le jeu : on le retient et on en tente un autre
      noterRefus(mot);
    }
    enTrain = false;
  }

  // ---------- 5. Petit panneau d'info ----------
  const panneau = document.createElement("div");
  panneau.style.cssText =
    "position:fixed;bottom:8px;left:8px;z-index:99999;background:#000c;color:#0f0;" +
    "font:13px monospace;padding:6px 10px;border-radius:6px;pointer-events:none";
  document.body.appendChild(panneau);
  function afficher(txt) { panneau.textContent = "[Bot] " + txt; }

  document.addEventListener("keydown", (e) => {
    if (e.key === "F2") {
      actif = !actif;
      afficher(actif ? "Actif" : "En pause (F2)");
    }
  });

  chargerDico();
  // Réagit dès que la page change (début de tour, nouvelle syllabe)
  new MutationObserver(() => jouerTour()).observe(document.body, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"],
  });
  setInterval(jouerTour, 100); // sécurité si un changement est raté
})();

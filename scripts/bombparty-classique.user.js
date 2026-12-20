// ==UserScript==
// @name         Bot Bomb Party - classique multilangue (projet scolaire)
// @namespace    https://github.com/louismaillet/jklm-bombparty-bot
// @version      3.3
// @description  Détecte la langue du salon, charge le bon dictionnaire et tape le mot avec un délai
// @match        *://jklm.fun/*
// @match        *://*.jklm.fun/games/bombparty
// @match        *://*.jklm.fun/games/bombparty/*
// @match        *://*.jklm.fun/games/bombparty?*
// @homepageURL  https://github.com/louismaillet/jklm-bombparty-bot
// @downloadURL  https://raw.githubusercontent.com/louismaillet/jklm-bombparty-bot/main/scripts/bombparty-classique.user.js
// @updateURL    https://raw.githubusercontent.com/louismaillet/jklm-bombparty-bot/main/scripts/bombparty-classique.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

// Mode "@grant none" : le script tourne dans la page et peut lire la variable "rules" du jeu,
// qui contient le dictionnaire choisi pour le salon (rules.dictionaryId.value).

(function () {
  "use strict";

  // ---------- 0. Page principale (jklm.fun) : garder le chat utilisable ----------
  // Quand c'est ton tour, le jeu met le curseur dans sa zone de mot.
  // Si tu étais en train d'écrire dans le chat, on remet le curseur dans le chat.
  if (location.hostname === "jklm.fun") {
    let derniereFrappe = 0;
    const estChat = (el) => el?.matches?.(".chat .input textarea");
    const noterFrappe = (e) => { if (estChat(e.target)) derniereFrappe = Date.now(); };
    document.addEventListener("keydown", noterFrappe, true);
    document.addEventListener("input", noterFrappe, true);
    document.addEventListener("focusout", (e) => {
      const chat = e.target;
      if (!estChat(chat)) return;
      setTimeout(() => {
        const versLeJeu = document.activeElement?.tagName === "IFRAME";
        if (versLeJeu && Date.now() - derniereFrappe < 3000) {
          const fin = chat.value.length;
          chat.focus();
          chat.setSelectionRange(fin, fin);   // curseur à la fin de ton message
        }
      }, 50);
    }, true);
    return; // le reste du script ne concerne que le cadre du jeu
  }

  // ---------- Réglages des délais (en millisecondes) ----------
  const REACTION_MIN = 700, REACTION_MAX = 1500;    // temps avant de commencer à taper
  const FRAPPE_MIN = 2200, FRAPPE_MAX = 3500;       // durée pour taper le premier mot
  const SECOURS_MIN = 800, SECOURS_MAX = 1200;      // durée pour taper un mot de secours

  // ---------- Dictionnaires par langue ----------
  const CDN = "https://cdn.jsdelivr.net";
  const FREQ = (l) => `${CDN}/gh/hermitdave/FrequencyWords@master/content/2018/${l}/${l}_50k.txt`;
  const LANGUES = {
    fr: { nom: "français",  dico: `${CDN}/npm/an-array-of-french-words/index.json`,     freq: FREQ("fr") },
    en: { nom: "anglais",   dico: `${CDN}/npm/an-array-of-english-words/index.json`,    freq: FREQ("en") },
    es: { nom: "espagnol",  dico: `${CDN}/npm/an-array-of-spanish-words/index.json`,    freq: FREQ("es") },
    de: { nom: "allemand",  dico: `${CDN}/npm/an-array-of-german-words/words.json`,     freq: FREQ("de") },
    it: { nom: "italien",   dico: `${CDN}/npm/an-array-of-italian-words/words.json`,    freq: FREQ("it") },
    pt: { nom: "portugais", dico: `${CDN}/npm/an-array-of-portuguese-words/words.json`, freq: FREQ("pt") },
  };

  // Formes de verbes rares que jklm refuse souvent (surtout en français)
  const FIN_RARE = {
    fr: /(assent|assiez|assions|asses|ussent|ussiez|ussions|issiez|issions|erions|eriez|eraient|iraient|irions|iriez|ames|ates|imes|ites)$/,
  };

  const charges = {};            // langue -> { index, courants } (gardé en mémoire)
  let langue = null;             // langue en cours
  let enChargement = false;
  let motsUtilises = new Set();
  let lettresRestantes = new Set("abcdefghijklmnopqrstuvwxyz");
  let enTrain = false;
  let actif = true;

  const refuses = new Set(JSON.parse(localStorage.getItem("botRefuses") || "[]"));
  const noterRefus = (m) => { refuses.add(m); localStorage.setItem("botRefuses", JSON.stringify([...refuses])); };

  const sansAccents = (m) => m.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const hasard = (min, max) => min + Math.random() * (max - min);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- 1. Détection de la langue ----------
  function detecterLangue() {
    // Valeur du jeu, par exemple "fr", "en", "es"... On garde les 2 premières lettres
    let id = "";
    try { id = String(rules?.dictionaryId?.value || ""); } catch (e) {}
    let code = id.slice(0, 2).toLowerCase();
    if (LANGUES[code]) return code;
    // Secours : on lit le texte affiché ("Français", "English", "Español"...)
    const texte = sansAccents((document.querySelector(".dictionary")?.textContent || document.body.innerText.slice(0, 400)).toLowerCase());
    if (texte.includes("francais") || texte.includes("french")) return "fr";
    if (texte.includes("espanol") || texte.includes("spanish")) return "es";
    if (texte.includes("deutsch") || texte.includes("german")) return "de";
    if (texte.includes("italiano") || texte.includes("italian")) return "it";
    if (texte.includes("portugues")) return "pt";
    if (texte.includes("english") || texte.includes("anglais")) return "en";
    return "fr";
  }

  // ---------- 2. Chargement du dictionnaire ----------
  async function chargerLangue(code) {
    if (charges[code] || enChargement) return;
    enChargement = true;
    const L = LANGUES[code];
    afficher(`Chargement du dictionnaire ${L.nom}...`);
    try {
      const [dico, freq] = await Promise.all([
        fetch(L.dico).then((r) => r.json()),
        fetch(L.freq).then((r) => r.text()),
      ]);
      const index = new Map();
      const tous = new Map();                   // version sans accents -> mot d'origine
      for (const brut of dico) {
        const original = brut.toLowerCase();
        const mot = sansAccents(original);
        if (!/^[a-z]+$/.test(mot) || tous.has(mot)) continue;
        tous.set(mot, original);
        const vues = new Set();
        for (const t of [1, 2, 3]) {
          for (let i = 0; i + t <= mot.length; i++) {
            const syl = mot.slice(i, i + t);
            if (vues.has(syl)) continue;
            vues.add(syl);
            if (!index.has(syl)) index.set(syl, []);
            index.get(syl).push(mot);
          }
        }
      }
      const courants = new Set();
      for (const ligne of freq.split("\n")) {
        const mot = sansAccents(ligne.split(" ")[0].toLowerCase());
        if (tous.has(mot)) courants.add(mot);
      }
      charges[code] = { index, courants, tous };
      afficher(`Prêt en ${L.nom} (${courants.size} mots courants). F2 = pause`);
    } catch (e) {
      afficher(`Erreur : dictionnaire ${L.nom} non chargé`);
    }
    enChargement = false;
  }

  // ---------- 3. Choix du mot ----------
  function choisirMot(syllabe, essais, tailleMax) {
    const { index, courants } = charges[langue];
    // L'index couvre 1 à 3 lettres ; pour une syllabe plus longue on filtre à partir des 3 premières
    const tousMots = syllabe.length <= 3
      ? index.get(syllabe) || []
      : (index.get(syllabe.slice(0, 3)) || []).filter((m) => m.includes(syllabe));
    const libre = (m) => !motsUtilises.has(m) && !essais.has(m) && !refuses.has(langue + ":" + m);
    let base = tousMots.filter((m) => courants.has(m) && libre(m));
    if (!base.length) base = tousMots.filter(libre);
    const rare = FIN_RARE[langue];
    const candidats = base.filter((m) => m.length <= tailleMax && !(rare && rare.test(m)));
    const liste = candidats.length ? candidats : base.filter((m) => m.length <= 30);
    if (!liste.length) return null;
    const longs = liste.sort((a, b) => b.length - a.length).slice(0, 60);
    let meilleur = longs[0], score = -1;
    for (const m of longs) {
      const s = new Set([...m].filter((c) => lettresRestantes.has(c))).size + Math.random() * 2;
      if (s > score) { score = s; meilleur = m; }
    }
    return meilleur;
  }

  // ---------- 4. Écriture avec un rythme humain ----------
  async function ecrire(input, mot, dureeTotale) {
    input.value = "";   // pas de focus : le bot écrit sans prendre ton curseur
    const poids = [...mot].map(() => 0.5 + Math.random());
    const somme = poids.reduce((a, b) => a + b, 0);
    for (let i = 0; i < mot.length; i++) {
      input.value += mot[i];
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await pause((poids[i] / somme) * dureeTotale);
    }
    input.closest("form")?.requestSubmit();
  }

  // ---------- 5. Boucle principale ----------
  const estMonTour = (zone) => zone && !zone.hidden && !zone.closest(".round")?.hidden;
  const lireSyllabe = () => sansAccents((document.querySelector(".syllable")?.textContent || "").trim().toLowerCase());

  async function jouerTour() {
    // Langue du salon : on recharge si elle a changé
    const code = detecterLangue();
    if (code !== langue) {
      langue = code;
      motsUtilises = new Set();
    }
    if (!charges[langue]) { chargerLangue(langue); return; }

    const zone = document.querySelector(".selfTurn");
    if (!actif || enTrain || !estMonTour(zone)) return;
    const syllabe = lireSyllabe();
    const input = zone.querySelector("input");
    if (!syllabe || !input) return;

    enTrain = true;
    const essais = new Set();
    await pause(hasard(REACTION_MIN, REACTION_MAX));

    while (estMonTour(zone) && lireSyllabe() === syllabe && essais.size < 5) {
      const premier = essais.size === 0;
      const mot = choisirMot(syllabe, essais, premier ? 16 : 10);
      if (!mot) { afficher(`Aucun mot pour "${syllabe}"`); break; }
      essais.add(mot);
      const aTaper = charges[langue].tous.get(mot);   // mot avec ses accents (ñ, é...)
      afficher(`${syllabe} -> ${aTaper}`);
      await ecrire(input, aTaper, premier ? hasard(FRAPPE_MIN, FRAPPE_MAX) : hasard(SECOURS_MIN, SECOURS_MAX));

      // On attend la réponse du jeu (600 ms max)
      for (let t = 0; t < 30 && estMonTour(zone) && lireSyllabe() === syllabe; t++) await pause(20);

      if (!estMonTour(zone) || lireSyllabe() !== syllabe) {
        motsUtilises.add(mot);
        [...mot].forEach((c) => lettresRestantes.delete(c));
        if (!lettresRestantes.size) lettresRestantes = new Set("abcdefghijklmnopqrstuvwxyz");
        break;
      }
      noterRefus(langue + ":" + mot);
    }
    enTrain = false;
  }

  // ---------- 6. Panneau d'info et pause ----------
  const panneau = document.createElement("div");
  panneau.style.cssText =
    "position:fixed;bottom:8px;left:8px;z-index:99999;background:#000c;color:#0f0;" +
    "font:13px monospace;padding:6px 10px;border-radius:6px;pointer-events:none";
  document.body.appendChild(panneau);
  function afficher(txt) { panneau.textContent = "[Bot] " + txt; }

  document.addEventListener("keydown", (e) => {
    if (e.key === "F2") { actif = !actif; afficher(actif ? "Actif" : "En pause (F2)"); }
  });

  afficher("Démarrage...");
  setInterval(jouerTour, 100);
})();

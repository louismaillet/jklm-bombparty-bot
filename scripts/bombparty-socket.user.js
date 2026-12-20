// ==UserScript==
// @name         Bot Bomb Party - version socket (projet scolaire)
// @namespace    https://github.com/louismaillet/jklm-bombparty-bot
// @version      2.0
// @description  Répond dès que le serveur annonce ton tour, sans attendre l'affichage
// @match        *://*.jklm.fun/games/bombparty
// @match        *://*.jklm.fun/games/bombparty/*
// @match        *://*.jklm.fun/games/bombparty?*
// @homepageURL  https://github.com/louismaillet/jklm-bombparty-bot
// @downloadURL  https://raw.githubusercontent.com/louismaillet/jklm-bombparty-bot/main/scripts/bombparty-socket.user.js
// @updateURL    https://raw.githubusercontent.com/louismaillet/jklm-bombparty-bot/main/scripts/bombparty-socket.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

// Mode "@grant none" : le script tourne dans la page elle-même, il peut donc utiliser
// les variables du jeu : socket (connexion au serveur), selfPeerId (ton id), milestone (état de la partie)

(function () {
  "use strict";

  const URL_DICO = "https://cdn.jsdelivr.net/npm/an-array-of-french-words/index.json";
  const URL_FREQ = "https://cdn.jsdelivr.net/gh/hermitdave/FrequencyWords@master/content/2018/fr/fr_50k.txt";
  const ALPHABET = "abcdefghijklmnopqrstuvwxyz";
  const FIN_RARE = /(assent|assiez|assions|asses|ussent|ussiez|ussions|issiez|issions|erions|eriez|eraient|iraient|irions|iriez|ames|ates|imes|ites)$/;

  let index = null;                 // syllabe -> mots
  const courants = new Set();       // mots réels et courants
  const motsUtilises = new Set();   // mots déjà joués par n'importe quel joueur
  const dernierMot = {};            // dernier mot tapé par chaque joueur
  let lettresRestantes = new Set(ALPHABET);
  let actif = true;

  let syllabeEnCours = null;        // syllabe de notre tour
  let motEnvoye = null;             // mot qu'on vient d'envoyer
  let essais = new Set();           // mots essayés pendant ce tour

  const refuses = new Set(JSON.parse(localStorage.getItem("botRefuses") || "[]"));
  const noterRefus = (m) => { refuses.add(m); localStorage.setItem("botRefuses", JSON.stringify([...refuses])); };

  // ---------- 1. Dictionnaire ----------
  const sansAccents = (m) => m.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  async function chargerDico() {
    afficher("Chargement du dictionnaire...");
    try {
      const [dico, freq] = await Promise.all([
        fetch(URL_DICO).then((r) => r.json()),
        fetch(URL_FREQ).then((r) => r.text()),
      ]);
      index = new Map();
      const tous = new Set();
      for (const brut of dico) {
        const mot = sansAccents(brut.toLowerCase());
        if (!/^[a-z]+$/.test(mot) || tous.has(mot)) continue;
        tous.add(mot);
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
      for (const ligne of freq.split("\n")) {
        const mot = sansAccents(ligne.split(" ")[0].toLowerCase());
        if (tous.has(mot)) courants.add(mot);
      }
      afficher(`Bot socket prêt (${courants.size} mots courants). F2 = pause`);
      // Si c'est déjà notre tour au moment du chargement
      if (typeof milestone !== "undefined" && milestone?.currentPlayerPeerId === selfPeerId && milestone.syllable) {
        nouveauTour(milestone.syllable);
      }
    } catch (e) {
      afficher("Erreur : dictionnaire non chargé");
    }
  }

  // ---------- 2. Choix du mot ----------
  function choisirMot(syllabe, tailleMax) {
    const tousMots = index.get(syllabe) || [];
    const libre = (m) => !motsUtilises.has(m) && !essais.has(m) && !refuses.has(m);
    let base = tousMots.filter((m) => courants.has(m) && libre(m));
    if (!base.length) base = tousMots.filter(libre);
    const candidats = base.filter((m) => m.length <= tailleMax && !FIN_RARE.test(m));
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

  // ---------- 3. Envoi direct au serveur ----------
  function jouer() {
    if (!actif || !index || !syllabeEnCours) return;
    const mot = choisirMot(syllabeEnCours, essais.size === 0 ? 16 : 10);
    if (!mot) { afficher(`Aucun mot pour "${syllabeEnCours}"`); return; }
    essais.add(mot);
    motEnvoye = mot;
    socket.emit("setWord", mot, true); // même message que le jeu envoie quand tu appuies sur Entrée
    afficher(`${syllabeEnCours} -> ${mot}`);
  }

  function nouveauTour(syllabe) {
    syllabeEnCours = sansAccents(syllabe.toLowerCase());
    essais = new Set();
    jouer();
  }

  // ---------- 4. Écoute des messages du serveur ----------
  // Le serveur annonce à qui c'est le tour et la syllabe
  socket.on("nextTurn", (joueurId, syllabe) => {
    if (joueurId === selfPeerId) nouveauTour(syllabe);
    else syllabeEnCours = null;
  });

  // Début d'une manche : c'est peut-être déjà notre tour
  socket.on("setMilestone", (m) => {
    if (m.name === "round") {
      motsUtilises.clear();
      lettresRestantes = new Set(ALPHABET);
      if (m.currentPlayerPeerId === selfPeerId && m.syllable) nouveauTour(m.syllable);
    } else {
      syllabeEnCours = null;
    }
  });

  // Chaque joueur tape un mot : on retient le dernier
  socket.on("setPlayerWord", (joueurId, mot) => { dernierMot[joueurId] = mot; });

  // Mot accepté (pour n'importe quel joueur) : on le note comme déjà utilisé
  socket.on("correctWord", ({ playerPeerId }) => {
    const mot = playerPeerId === selfPeerId ? motEnvoye : dernierMot[playerPeerId];
    if (mot) motsUtilises.add(sansAccents(mot.toLowerCase()));
    if (playerPeerId === selfPeerId && motEnvoye) {
      [...motEnvoye].forEach((c) => lettresRestantes.delete(c));
      if (lettresRestantes.size === 0) lettresRestantes = new Set(ALPHABET);
      syllabeEnCours = null;
    }
  });

  // Mot refusé : on le retient et on renvoie un autre mot tout de suite
  socket.on("failWord", (joueurId, raison) => {
    if (joueurId !== selfPeerId || !syllabeEnCours) return;
    if (raison === "alreadyUsed") motsUtilises.add(motEnvoye);
    else noterRefus(motEnvoye);
    if (essais.size < 6) jouer();
  });

  // ---------- 5. Panneau d'info ----------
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
      if (actif && syllabeEnCours) jouer();
    }
  });

  chargerDico();
})();

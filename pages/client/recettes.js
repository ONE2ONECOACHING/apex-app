// APEX APP — Client : Recettes, « Ma semaine » et liste de courses
//
// Une recette : ingrédients pour `portions_base` portions (aliments à cuire en
// poids CRU, `rendement` = poids cuit / poids cru), macros d'une portion dans
// base_*. Le client choisit le nombre de portions et la taille d'une portion
// (Base ou 400…800 kcal), voit les quantités en pesée crue ou cuite, ajoute la
// recette à « Ma semaine » (table recettes_semaine, privée au client) et obtient
// la liste de courses (toujours en cru), rangée par rayon.

const REC_PALIERS = [400, 500, 600, 700, 800];

const REC_CATEGORIES = {
  petit_dej_sale:  { icon: '🥓', label: 'Matin salé' },
  petit_dej_sucre: { icon: '🥐', label: 'Matin sucré' },
  salade:          { icon: '🥗', label: 'Salade' },
  riz:             { icon: '🍚', label: 'Riz' },
  pates:           { icon: '🍝', label: 'Pâtes' },
  viande:          { icon: '🥩', label: 'Viande' },
  poisson:         { icon: '🐟', label: 'Poisson' },
  veggie:          { icon: '🥦', label: 'Végétarien' },
  batch:           { icon: '🍲', label: 'Batch cooking' },
  dessert:         { icon: '🍰', label: 'Dessert / collation' },
};

// Rayons de la liste de courses (catégorie de l'aliment → rayon), dans l'ordre du magasin
const REC_RAYONS = [
  { cle: 'frais',     label: '🥬 Fruits et légumes',             cats: ['legume', 'fruit'] },
  { cle: 'boucherie', label: '🥩 Viandes et poissons',            cats: ['viande', 'poisson'] },
  { cle: 'cremerie',  label: '🧀 Crèmerie et œufs',               cats: ['laitier', 'oeuf'] },
  { cle: 'feculents', label: '🍞 Pain, féculents, légumes secs',  cats: ['feculent', 'legumineuse'] },
  { cle: 'sauces',    label: '🫙 Sauces, huiles, condiments',     cats: ['condiment', 'huile'] },
  { cle: 'sucre',     label: '🍫 Épicerie sucrée, fruits secs',   cats: ['sucre', 'oleagineux'] },
  { cle: 'complement',label: '💪 Compléments',                    cats: ['complement'] },
  { cle: 'epices',    label: '🧂 Épices et herbes séchées',       cats: ['epices'] },
  { cle: 'autre',     label: '🛒 Autres',                         cats: [] },
];

const RecettesPage = {
  recettes: [],
  semaine: [],          // lignes de recettes_semaine
  onglet: 'recettes',   // recettes | semaine | courses
  categorie: 'all',
  recherche: '',
  _fiche: null,         // { id, portions, kcal, prot }
  _cache: null,         // { ts, recettes } — 5 min

  // ── Pesée crue / cuite (choix gardé dans le téléphone) ─────────────────
  get pesee() { return localStorage.getItem('recettesPesee') === 'cuite' ? 'cuite' : 'crue'; },
  set pesee(v) { localStorage.setItem('recettesPesee', v); },

  render() {
    return `
      <div class="app-header">
        <div>
          <div class="app-logo">ONE2ONE</div>
          <div class="app-title">Recettes</div>
        </div>
        <button class="header-btn" onclick="Router.confirmLogout()" title="Déconnexion">⏻</button>
      </div>
      <div class="tabs" style="margin-bottom:0.75rem;">
        <button class="tab" onclick="window.location.hash='#logbook'">📖 Journal</button>
        <button class="tab" onclick="window.location.hash='#plan'">📋 Plan</button>
        <button class="tab active" onclick="window.location.hash='#recettes'">🍽️ Recettes</button>
      </div>
      <div class="rec-onglets" id="recOnglets"></div>
      <div id="recBody"><div class="spinner" style="margin-top:3rem;"></div></div>
      <div id="recModal"></div>
      ${clientNav('logbook')}`;
  },

  async init() {
    const profile = Router.userProfile;
    if (!profile) return;
    if (profile.role === 'coach') { window.location.hash = '#coach-clients'; return; }
    this.categorie = 'all';
    this.recherche = '';
    this._fiche = null;
    const p = new URLSearchParams(window.location.hash.split('?')[1] || '');
    this.onglet = ['semaine', 'courses'].includes(p.get('vue')) ? p.get('vue') : 'recettes';

    try {
      const now = Date.now();
      const [recettes, semaine] = await Promise.all([
        this._cache && now - this._cache.ts < 300000 ? this._cache.recettes : db.getRecettesLite(),
        db.getRecettesSemaine().catch(() => []),
      ]);
      if (!this._cache || this._cache.recettes !== recettes) this._cache = { ts: now, recettes };
      this.recettes = recettes;
      this.semaine = semaine.filter(s => recettes.some(r => r.id === s.recette_id));
      this._rendre();
    } catch (e) {
      document.getElementById('recBody').innerHTML =
        '<div class="alert alert-error">Erreur de chargement des recettes.</div>';
    }
  },

  // ── Calculs ────────────────────────────────────────────────────────────

  catMeta(cat) { return REC_CATEGORIES[cat] || { icon: '🍴', label: cat || 'Autre' }; },

  _recette(id) { return this.recettes.find(r => r.id === id); },
  _dansSemaine(id) { return this.semaine.find(s => s.recette_id === id); },

  // Macros d'UNE portion à la taille choisie
  macrosPortion(r, kcal, prot) {
    const f = kcal ? kcal / r.base_kcal : 1;
    const m = {
      kcal: Math.round(kcal || r.base_kcal),
      proteines: Math.round(r.base_proteines * f),
      glucides: Math.round(r.base_glucides * f),
      lipides: Math.round(r.base_lipides * f),
    };
    if (prot && r.protein_boost) {
      const b = r.protein_boost;
      m.kcal += Math.round(b.kcal || 0);
      m.proteines += Math.round(b.proteines || 0);
      m.glucides += Math.round(b.glucides || 0);
      m.lipides += Math.round(b.lipides || 0);
    }
    return m;
  },

  // Ingrédients pour `portions` portions (quantités brutes, non arrondies, en cru)
  ingredients(r, portions, kcal, prot) {
    const f = (kcal ? kcal / r.base_kcal : 1) * portions / (r.portions_base || 1);
    const liste = (r.ingredients || []).map(i => ({ ...i, q: (Number(i.quantite) || 0) * f }));
    if (prot && r.protein_boost) {
      const b = r.protein_boost;
      liste.push({ nom: b.nom, unite: b.unite || 'g', q: (Number(b.quantite) || 0) * portions,
                   rayon: b.rayon || 'viande', rendement: b.rendement, boost: true });
    }
    return liste;
  },

  _uniteBase(u) {
    const x = String(u || '').trim().toLowerCase();
    if (/^pi[eè]ces?$/.test(x)) return 'pièce';
    if (/^tranches?$/.test(x)) return 'tranche';
    if (/^gousses?$/.test(x)) return 'gousse';
    if (/^pinc[ée]es?$/.test(x)) return 'pincée';
    return x;
  },

  _fraction(q) {
    const n = Math.max(0.5, Math.round(q * 2) / 2);
    const ent = Math.floor(n);
    return n % 1 ? (ent ? ent + '½' : '½') : String(n);
  },

  // « 150 g », « 2 pièces », « ½ pièce » ; en kg / L seulement pour les courses
  formatQ(q, unite, enKg) {
    const u = this._uniteBase(unite);
    if (u === 'g' || u === 'ml') {
      if (enKg && q >= 1000) return (Math.round(q / 100) / 10).toLocaleString('fr-FR') + (u === 'g' ? ' kg' : ' L');
      return Math.max(5, Math.round(q / 5) * 5) + ' ' + u;
    }
    const txt = this._fraction(q);
    const pluriel = q > 1.25 && ['pièce', 'tranche', 'gousse', 'pincée'].includes(u);
    return txt + ' ' + u + (pluriel ? 's' : '');
  },

  _cuisable(i) { return !!i.rendement && this._uniteBase(i.unite) === 'g'; },

  // ── Rendu général ──────────────────────────────────────────────────────

  _rendre() {
    const nb = this.semaine.length;
    document.getElementById('recOnglets').innerHTML = [
      ['recettes', '🍽️ Recettes'],
      ['semaine', `📅 Ma semaine${nb ? ` <span class="rec-onglet-nb">${nb}</span>` : ''}`],
      ['courses', '🛒 Courses'],
    ].map(([k, l]) => `<button class="rec-onglet${this.onglet === k ? ' on' : ''}" onclick="RecettesPage.voir('${k}')">${l}</button>`).join('');
    if (this.onglet === 'semaine') this._rendreSemaine();
    else if (this.onglet === 'courses') this._rendreCourses();
    else this._rendreCatalogue();
  },

  voir(onglet) {
    this.onglet = onglet;
    history.replaceState(null, '', '#recettes' + (onglet === 'recettes' ? '' : '?vue=' + onglet));
    this._rendre();
    window.scrollTo(0, 0);
  },

  // ── Onglet Recettes (catalogue) ────────────────────────────────────────

  _rendreCatalogue() {
    const cats = ['all', ...Object.keys(REC_CATEGORIES).filter(c => this.recettes.some(r => r.categorie === c)),
                  ...[...new Set(this.recettes.map(r => r.categorie))].filter(c => c && !REC_CATEGORIES[c])];
    document.getElementById('recBody').innerHTML = `
      <input class="input rec-recherche" id="recRecherche" type="search" placeholder="🔍 Chercher une recette ou un ingrédient"
        value="${escHtml(this.recherche)}" oninput="RecettesPage.chercher(this.value)">
      <div class="rec-cats">
        ${cats.map(c => {
          const m = c === 'all' ? { icon: '🍴', label: 'Tout' } : this.catMeta(c);
          return `<button class="rec-cat-btn${this.categorie === c ? ' active' : ''}"
            onclick="RecettesPage.setCategorie('${escHtml(c)}')">${m.icon} ${escHtml(m.label)}</button>`;
        }).join('')}
      </div>
      <div id="recList"></div>`;
    this._rendreListe();
  },

  chercher(v) { this.recherche = v; this._rendreListe(); },
  setCategorie(c) { this.categorie = c; this._rendreCatalogue(); },

  _rendreListe() {
    const el = document.getElementById('recList');
    if (!el) return;
    const q = this.recherche.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const liste = this.recettes.filter(r =>
      (this.categorie === 'all' || r.categorie === this.categorie)
      && (!q || norm(r.nom).includes(q) || (r.ingredients || []).some(i => norm(i.nom).includes(q))));

    if (!liste.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">🍽️</div>
        <div class="empty-text">Aucune recette trouvée.</div></div>`;
      return;
    }
    el.innerHTML = liste.map(r => this._carteHtml(r)).join('');
  },

  _carteHtml(r) {
    const cat = this.catMeta(r.categorie);
    const tot = r.base_proteines * 4 + r.base_glucides * 4 + r.base_lipides * 9 || 1;
    const sel = this._dansSemaine(r.id);
    return `
      <div class="rec-card" onclick="RecettesPage.ouvrir('${r.id}')">
        <div class="rec-card-header">
          ${r.photo_url
            ? `<img class="rec-vignette" src="${escHtml(r.photo_url)}" alt="" loading="lazy">`
            : `<div class="rec-cat-icon">${cat.icon}</div>`}
          <div class="rec-card-body">
            <div class="rec-card-nom">${escHtml(r.nom)}</div>
            <div class="rec-card-cat">${escHtml(cat.label)}${sel ? ' · <span class="rec-dans-semaine">✓ Ma semaine</span>' : ''}</div>
          </div>
          <div class="rec-card-kcal">${Math.round(r.base_kcal)}<span style="font-size:11px;font-weight:400;color:var(--gray-muted)"> kcal</span></div>
        </div>
        <div class="rec-macros-row">
          <div class="rec-macro-chip rec-p">P ${Math.round(r.base_proteines)}g</div>
          <div class="rec-macro-chip rec-g">G ${Math.round(r.base_glucides)}g</div>
          <div class="rec-macro-chip rec-l">L ${Math.round(r.base_lipides)}g</div>
        </div>
        <div class="rec-bar">
          <div style="flex:${Math.round(r.base_proteines * 4 / tot * 100)};background:var(--macro-p);"></div>
          <div style="flex:${Math.round(r.base_glucides * 4 / tot * 100)};background:var(--macro-g);"></div>
          <div style="flex:${Math.round(r.base_lipides * 9 / tot * 100)};background:var(--macro-l);"></div>
        </div>
      </div>`;
  },

  // ── Fiche d'une recette ────────────────────────────────────────────────

  async _chargerDetails(ids) {
    const manquants = ids.filter(id => { const r = this._recette(id); return r && !r._detail; });
    if (!manquants.length) return;
    const details = await db.getRecettesDetail(manquants);
    details.forEach(d => { const r = this._recette(d.id); if (r) Object.assign(r, d, { _detail: true }); });
  },

  async ouvrir(id) {
    const r = this._recette(id);
    if (!r) return;
    const s = this._dansSemaine(id);
    this._fiche = { id, portions: s ? s.portions : 1, kcal: s ? s.kcal_portion : null, prot: s ? s.plus_proteines : false };
    if (!r._detail) {
      document.getElementById('recModal').innerHTML = `
        <div class="modal-overlay"><div class="modal" style="display:flex;align-items:center;justify-content:center;min-height:180px;">
          <div class="spinner"></div></div></div>`;
      try { await this._chargerDetails([id]); }
      catch (_) { this.fermer(); toast('Impossible d\'ouvrir la recette', 'error'); return; }
    }
    this._rendreFiche();
  },

  fermer() {
    document.getElementById('recModal').innerHTML = '';
    this._fiche = null;
    this._rendre();
  },

  reglerFiche(champ, valeur) {
    const f = this._fiche;
    if (!f) return;
    if (champ === 'portions') f.portions = Math.min(30, Math.max(1, f.portions + valeur));
    else if (champ === 'kcal') f.kcal = valeur;
    else if (champ === 'prot') f.prot = !f.prot;
    else if (champ === 'pesee') this.pesee = valeur;
    this._rendreFiche();
  },

  _rendreFiche() {
    const f = this._fiche;
    const r = f && this._recette(f.id);
    if (!r) return;
    const cat = this.catMeta(r.categorie);
    const m = this.macrosPortion(r, f.kcal, f.prot);
    const ings = this.ingredients(r, f.portions, f.kcal, f.prot);
    const cuite = this.pesee === 'cuite';
    const aCuire = ings.some(i => this._cuisable(i));
    const sel = this._dansSemaine(r.id);
    const memeReglage = sel && sel.portions === f.portions && (sel.kcal_portion || null) === (f.kcal || null)
      && !!sel.plus_proteines === !!f.prot;

    const ligne = i => {
      const cuit = cuite && this._cuisable(i);
      const q = cuit ? i.q * i.rendement : i.q;
      const etat = this._cuisable(i) ? `<span class="rec-etat${cuit ? ' cuit' : ''}">${cuit ? 'cuit' : 'cru'}</span>` : '';
      return `<div class="rec-ingredient-row${i.boost ? ' rec-boost' : ''}">
          <span>${i.boost ? '➕ ' : ''}${escHtml(i.nom)} ${etat}</span>
          <span class="rec-ingredient-qty">${escHtml(this.formatQ(q, i.unite))}</span>
        </div>`;
    };

    const creneau = document.getElementById('recCreneau')?.value;
    const contenu = `
          ${r.photo_url ? `<img class="rec-photo" src="${escHtml(r.photo_url)}" alt="">` : ''}
          <div class="modal-title">
            ${escHtml(r.nom)}
            <button class="modal-close" onclick="RecettesPage.fermer()">×</button>
          </div>
          <div style="font-size:12px;color:var(--gray-muted);margin-top:-0.75rem;margin-bottom:1rem;">${cat.icon} ${escHtml(cat.label)}</div>

          <div class="rec-reglage">
            <div class="rec-reglage-label">Portions</div>
            <div class="rec-stepper">
              <button onclick="RecettesPage.reglerFiche('portions', -1)" ${f.portions <= 1 ? 'disabled' : ''}>−</button>
              <span>${f.portions}</span>
              <button onclick="RecettesPage.reglerFiche('portions', 1)">+</button>
            </div>
          </div>

          <div class="rec-reglage-label" style="margin-bottom:6px;">Taille d'une portion</div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:0.75rem;">
            <button class="rec-kcal-btn${!f.kcal ? ' active' : ''}" onclick="RecettesPage.reglerFiche('kcal', null)">Base · ${Math.round(r.base_kcal)}</button>
            ${REC_PALIERS.map(t => `<button class="rec-kcal-btn${f.kcal === t ? ' active' : ''}"
              onclick="RecettesPage.reglerFiche('kcal', ${t})">${t}</button>`).join('')}
          </div>
          ${r.protein_boost ? `
            <button class="rec-prot-btn${f.prot ? ' active' : ''}" onclick="RecettesPage.reglerFiche('prot')"
              style="margin-bottom:1rem;font-size:13px;width:100%;height:40px;border-radius:var(--radius-sm);">
              🥩 Option + protéines${f.prot ? ' ✓' : ''}
            </button>` : ''}

          <div class="card card-dark" style="margin-bottom:1.25rem;">
            <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.08em;opacity:0.6;text-align:center;margin-bottom:6px;">Pour 1 portion</div>
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center;">
              <div><div style="font-size:22px;font-weight:700;color:var(--gold);line-height:1.1;">${m.kcal}</div><div class="macro-label">kcal</div></div>
              <div><div class="macro-val">${m.proteines}g</div><div class="macro-label" style="color:var(--macro-p)">Prot</div></div>
              <div><div class="macro-val">${m.glucides}g</div><div class="macro-label" style="color:var(--macro-g)">Gluc</div></div>
              <div><div class="macro-val">${m.lipides}g</div><div class="macro-label" style="color:var(--macro-l)">Lip</div></div>
            </div>
          </div>

          <div class="rec-ing-entete">
            <div class="rec-section-title" style="margin:0;">Ingrédients · ${f.portions} portion${f.portions > 1 ? 's' : ''}</div>
            ${aCuire ? `<div class="rec-pesee">
              <button class="${cuite ? '' : 'on'}" onclick="RecettesPage.reglerFiche('pesee', 'crue')">Pesée crue</button>
              <button class="${cuite ? 'on' : ''}" onclick="RecettesPage.reglerFiche('pesee', 'cuite')">Pesée cuite</button>
            </div>` : ''}
          </div>
          ${aCuire && cuite ? `<div class="rec-aide">Poids après cuisson : pèse les aliments marqués « cuit » une fois cuits.</div>` : ''}
          <div style="margin-bottom:1.25rem;">${ings.map(ligne).join('')}</div>

          ${r.preparation ? `
            <div class="rec-section-title">Préparation</div>
            <div style="font-size:14px;color:var(--gray);line-height:1.75;margin-bottom:1.5rem;white-space:pre-line;">${escHtml(r.preparation)}</div>` : ''}

          <div id="recFicheMsg"></div>
          ${sel ? `
            <button class="btn btn-primary" onclick="RecettesPage.ajouterSemaine()" ${memeReglage ? 'disabled' : ''}>
              ${memeReglage ? '✓ Dans ma semaine' : '✓ Mettre à jour dans ma semaine'}</button>
            <button class="btn btn-ghost" style="margin-top:0.5rem;" onclick="RecettesPage.retirerSemaine('${r.id}', true)">Retirer de ma semaine</button>`
          : `<button class="btn btn-primary" onclick="RecettesPage.ajouterSemaine()">📅 Ajouter à ma semaine</button>`}

          <div class="rec-journal">
            <select class="input" id="recCreneau" style="margin-bottom:0.5rem;">
              <option value="petit_dejeuner">🌅 Petit-déjeuner</option>
              <option value="collation_matin">🍎 Collation matin</option>
              <option value="dejeuner" selected>🍽️ Déjeuner</option>
              <option value="collation_apres_midi">🥜 Collation après-midi</option>
              <option value="diner">🌙 Dîner</option>
              <option value="collation_soir">🫖 Collation soir</option>
            </select>
            <button class="btn btn-secondary" id="recBtnJournal" onclick="RecettesPage.ajouterJournal()">${this._libelleJournal()}</button>
          </div>`;

    // Fenêtre déjà ouverte sur cette recette : on ne remplace que son contenu
    // (sinon l'animation d'ouverture rejoue et l'écran saute à chaque réglage)
    const ouverte = document.querySelector(`#recModal .modal[data-fiche="${r.id}"]`);
    if (ouverte) {
      const scroll = ouverte.scrollTop;
      ouverte.innerHTML = contenu;
      ouverte.scrollTop = scroll;
    } else {
      document.getElementById('recModal').innerHTML = `
        <div class="modal-overlay" onclick="if(event.target===this)RecettesPage.fermer()">
          <div class="modal" data-fiche="${r.id}" style="padding-bottom:calc(1.5rem + env(safe-area-inset-bottom,12px));">${contenu}</div>
        </div>`;
    }
    if (creneau && document.getElementById('recCreneau')) document.getElementById('recCreneau').value = creneau;
  },

  // ── Ma semaine ─────────────────────────────────────────────────────────

  async ajouterSemaine() {
    const f = this._fiche;
    if (!f) return;
    try {
      const ligne = await db.setRecetteSemaine(f.id, f.portions, f.kcal || null, f.prot);
      this.semaine = this.semaine.filter(s => s.recette_id !== f.id).concat(ligne);
      toast('Ajoutée à ta semaine');
      this.fermer();
    } catch (e) {
      document.getElementById('recFicheMsg').innerHTML = `<div class="alert alert-error">${escHtml(e.message)}</div>`;
    }
  },

  async retirerSemaine(recetteId, depuisFiche) {
    try {
      await db.retirerRecetteSemaine(recetteId);
      this.semaine = this.semaine.filter(s => s.recette_id !== recetteId);
      if (depuisFiche) this.fermer(); else this._rendre();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  },

  async portionsSemaine(recetteId, delta) {
    const s = this._dansSemaine(recetteId);
    if (!s) return;
    const n = Math.min(30, Math.max(1, s.portions + delta));
    if (n === s.portions) return;
    s.portions = n;
    this._rendre();
    try { await db.setRecetteSemaine(recetteId, n, s.kcal_portion, s.plus_proteines); }
    catch (e) { toast('Erreur : ' + e.message, 'error'); }
  },

  async viderSemaine() {
    if (!confirm('Retirer toutes les recettes de ta semaine ?')) return;
    try {
      await db.viderRecettesSemaine();
      this.semaine = [];
      localStorage.removeItem(this._cleCoches());
      this._rendre();
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  },

  _rendreSemaine() {
    const el = document.getElementById('recBody');
    if (!this.semaine.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">📅</div>
        <div class="empty-text">Choisis les recettes que tu veux cuisiner cette semaine :
        ouvre une recette, règle le nombre de portions, puis « Ajouter à ma semaine ».</div>
        <button class="btn btn-primary" style="margin-top:1rem;" onclick="RecettesPage.voir('recettes')">🍽️ Voir les recettes</button></div>`;
      return;
    }
    const total = this.semaine.reduce((t, s) => t + s.portions, 0);
    el.innerHTML = `
      <div class="rec-semaine-resume">${this.semaine.length} recette${this.semaine.length > 1 ? 's' : ''} · ${total} portion${total > 1 ? 's' : ''}</div>
      ${this.semaine.map(s => {
        const r = this._recette(s.recette_id);
        const m = this.macrosPortion(r, s.kcal_portion, s.plus_proteines);
        return `<div class="rec-semaine-item">
          <div class="rec-semaine-nom" onclick="RecettesPage.ouvrir('${r.id}')">
            <div>${this.catMeta(r.categorie).icon} ${escHtml(r.nom)}</div>
            <div class="rec-semaine-detail">${m.kcal} kcal la portion${s.plus_proteines ? ' · + protéines' : ''}</div>
          </div>
          <div class="rec-stepper petit">
            <button onclick="RecettesPage.portionsSemaine('${r.id}', -1)" ${s.portions <= 1 ? 'disabled' : ''}>−</button>
            <span>${s.portions}</span>
            <button onclick="RecettesPage.portionsSemaine('${r.id}', 1)">+</button>
          </div>
          <button class="rec-semaine-x" onclick="RecettesPage.retirerSemaine('${r.id}')" aria-label="Retirer">×</button>
        </div>`;
      }).join('')}
      <button class="btn btn-primary" style="margin-top:1rem;" onclick="RecettesPage.voir('courses')">🛒 Voir ma liste de courses</button>
      <button class="btn btn-ghost" style="margin-top:0.5rem;" onclick="RecettesPage.viderSemaine()">Vider ma semaine</button>`;
  },

  // ── Liste de courses ───────────────────────────────────────────────────

  _cleCoches() { return 'apex_courses_' + (Router.userProfile?.id || ''); },
  _coches() { try { return new Set(JSON.parse(localStorage.getItem(this._cleCoches()) || '[]')); } catch (_) { return new Set(); } },

  // Additionne les ingrédients (en cru) de toutes les recettes de la semaine
  _listeCourses() {
    const lignes = new Map();
    this.semaine.forEach(s => {
      const r = this._recette(s.recette_id);
      if (!r) return;
      this.ingredients(r, s.portions, s.kcal_portion, s.plus_proteines).forEach(i => {
        const u = this._uniteBase(i.unite);
        const mesure = ['g', 'ml', 'pièce', 'tranche', 'gousse'].includes(u);
        // g et ml s'additionnent (1 ml ≈ 1 g) : pas deux lignes pour le même produit
        const cle = i.nom.trim().toLowerCase() + '|' + (u === 'ml' ? 'g' : mesure ? u : '');
        const l = lignes.get(cle) || { cle, nom: i.nom.trim(), unite: u, mesure, q: 0, rayon: i.rayon, recettes: new Set() };
        l.q += i.q;
        l.recettes.add(r.nom);
        lignes.set(cle, l);
      });
    });
    const groupes = REC_RAYONS.map(g => ({ ...g, lignes: [] }));
    const autre = groupes[groupes.length - 1];
    lignes.forEach(l => (groupes.find(g => g.cats.includes(l.rayon)) || autre).lignes.push(l));
    groupes.forEach(g => g.lignes.sort((a, b) => a.nom.localeCompare(b.nom, 'fr')));
    return groupes.filter(g => g.lignes.length);
  },

  _qCourses(l) {
    if (!l.mesure) return '';
    if (l.unite === 'g' || l.unite === 'ml') return this.formatQ(l.q, l.unite, true);
    // On achète des pièces entières
    const n = Math.ceil(l.q - 0.01);
    return n + ' ' + l.unite + (n > 1 ? 's' : '');
  },

  async _rendreCourses() {
    const el = document.getElementById('recBody');
    if (!this.semaine.length) {
      el.innerHTML = `<div class="empty-state"><div class="empty-icon">🛒</div>
        <div class="empty-text">Ta liste de courses se remplit toute seule avec les recettes de ta semaine.</div>
        <button class="btn btn-primary" style="margin-top:1rem;" onclick="RecettesPage.voir('recettes')">🍽️ Choisir des recettes</button></div>`;
      return;
    }
    if (this.semaine.some(s => !this._recette(s.recette_id)?._detail)) {
      el.innerHTML = '<div class="spinner" style="margin-top:3rem;"></div>';
      try { await this._chargerDetails(this.semaine.map(s => s.recette_id)); }
      catch (e) { el.innerHTML = `<div class="alert alert-error">${escHtml(e.message)}</div>`; return; }
      if (this.onglet !== 'courses') return;
    }
    const coches = this._coches();
    const groupes = this._listeCourses();
    const nb = groupes.reduce((t, g) => t + g.lignes.length, 0);
    const faits = groupes.reduce((t, g) => t + g.lignes.filter(l => coches.has(l.cle)).length, 0);
    el.innerHTML = `
      <div class="rec-courses-barre">
        <span>${faits} / ${nb} dans le panier</span>
        <span>
          <button class="btn-link" onclick="RecettesPage.partagerCourses()">📋 Copier</button>
          ${faits ? '<button class="btn-link" onclick="RecettesPage.decocherTout()">Tout décocher</button>' : ''}
        </span>
      </div>
      ${groupes.map(g => `
        <div class="rec-rayon">
          <div class="rec-rayon-titre">${g.label}</div>
          ${g.lignes.map(l => `
            <label class="rec-course${coches.has(l.cle) ? ' fait' : ''}" data-info="${escHtml([...l.recettes].join(' · '))}">
              <input type="checkbox" ${coches.has(l.cle) ? 'checked' : ''} onchange="RecettesPage.cocher('${encodeURIComponent(l.cle)}', this.checked)">
              <span class="rec-course-nom">${escHtml(l.nom)}</span>
              <span class="rec-course-q">${escHtml(this._qCourses(l))}</span>
            </label>`).join('')}
        </div>`).join('')}
      <div class="rec-aide" style="margin-top:0.75rem;">Quantités en poids cru, pour ${this.semaine.reduce((t, s) => t + s.portions, 0)} portions.</div>`;
  },

  cocher(cleEnc, oui) {
    const cle = decodeURIComponent(cleEnc);
    const c = this._coches();
    if (oui) c.add(cle); else c.delete(cle);
    localStorage.setItem(this._cleCoches(), JSON.stringify([...c]));
    this._rendreCourses();
  },

  decocherTout() {
    localStorage.removeItem(this._cleCoches());
    this._rendreCourses();
  },

  async partagerCourses() {
    const coches = this._coches();
    const texte = '🛒 Liste de courses\n' + this._listeCourses().map(g =>
      '\n' + g.label + '\n' + g.lignes.filter(l => !coches.has(l.cle))
        .map(l => '- ' + l.nom + (this._qCourses(l) ? ' : ' + this._qCourses(l) : '')).join('\n')).join('\n');
    try {
      if (navigator.share) await navigator.share({ text: texte });
      else { await navigator.clipboard.writeText(texte); toast('Liste copiée'); }
    } catch (_) { /* partage annulé */ }
  },

  // ── Journal (1 portion) ────────────────────────────────────────────────

  _libelleJournal() {
    const n = this._fiche?.portions || 1;
    return `📖 Ajouter ${n} portion${n > 1 ? 's' : ''} au journal`;
  },

  async ajouterJournal() {
    const f = this._fiche;
    const r = f && this._recette(f.id);
    const profile = Router.userProfile;
    if (!r || !profile) return;
    const m = this.macrosPortion(r, f.kcal, f.prot);
    const n = f.portions || 1;
    const suffix = [n > 1 ? `${n} portions` : '', f.kcal ? `${f.kcal} kcal` : '', f.prot ? '+Prot' : ''].filter(Boolean).join(' · ');
    const btn = document.getElementById('recBtnJournal');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Ajout…'; }
    try {
      await db.addJournalEntry({
        profile_id: profile.id, date_entree: todayStr(), creneau: document.getElementById('recCreneau').value,
        nom: r.nom + (suffix ? ` (${suffix})` : ''),
        calories: m.kcal * n, proteines: m.proteines * n, glucides: m.glucides * n, lipides: m.lipides * n, source: 'manuel',
      });
      toast('Ajouté au journal');
    } catch (e) {
      toast('Erreur : ' + e.message, 'error');
    }
    if (btn) { btn.disabled = false; btn.textContent = this._libelleJournal(); }
  },
};

// APEX APP — Coach : Bibliothèque › Recettes (liste et éditeur)
//
// Chaque ingrédient est relié à un aliment de la base (aliment_id) : calories et
// macros de la recette calculées automatiquement, rayon de la liste de courses
// (catégorie de l'aliment) et rendement à la cuisson (pesée cuite côté client)
// recopiés dans l'ingrédient. Aliments à cuire : quantité en poids CRU.
// Épices, herbes : ingrédient sans aliment (pas de calories), avec un rayon.

const CoachRecettesPage = {
  recettes: [],
  _recherche: '',
  _categorie: 'all',

  render() {
    return `
      <div class="app-header">
        <div>
          <div class="app-logo">ONE2ONE · COACH</div>
          <div class="app-title">Recettes</div>
        </div>
      </div>
      ${biblioNav('coach-recettes')}
      <div style="display:flex;gap:10px;align-items:center;margin-bottom:12px;flex-wrap:wrap;">
        <input type="text" class="input" placeholder="🔍 Rechercher une recette ou un ingrédient…" id="crRecherche"
          style="flex:1;min-width:200px;height:42px;" value="${escHtml(this._recherche)}"
          oninput="CoachRecettesPage._recherche=this.value;CoachRecettesPage._rendreListe()">
        <button class="btn btn-primary btn-small" onclick="window.location.hash='#coach-recette-edit'">+ Nouvelle recette</button>
      </div>
      <div id="crFiltres"></div>
      <div id="crListe"><div class="spinner" style="margin-top:2rem;"></div></div>`;
  },

  async init() {
    try {
      this.recettes = await db.getRecettesCoach();
      this._rendreFiltres();
      this._rendreListe();
    } catch (e) {
      document.getElementById('crListe').innerHTML = `<div class="alert alert-error">${escHtml(e.message)}</div>`;
    }
  },

  _rendreFiltres() {
    const cats = [...new Set(this.recettes.map(r => r.categorie))];
    document.getElementById('crFiltres').innerHTML = `<div class="rec-cats">
      ${['all', 'masquees', ...Object.keys(REC_CATEGORIES), ...cats.filter(c => !REC_CATEGORIES[c])].map(c => {
        const m = c === 'all' ? { icon: '🍴', label: 'Toutes' } : c === 'masquees' ? { icon: '🙈', label: 'Masquées' } : RecettesPage.catMeta(c);
        const n = c === 'all' ? this.recettes.length : c === 'masquees' ? this.recettes.filter(r => !r.actif).length
          : this.recettes.filter(r => r.categorie === c).length;
        if (!n && c !== 'all') return '';
        return `<button class="rec-cat-btn${this._categorie === c ? ' active' : ''}"
          onclick="CoachRecettesPage._categorie='${escHtml(c)}';CoachRecettesPage._rendreFiltres();CoachRecettesPage._rendreListe()">
          ${m.icon} ${escHtml(m.label)} <span style="opacity:.6">${n}</span></button>`;
      }).join('')}</div>`;
  },

  // Ingrédient pas encore relié à un aliment (ni épice / herbe sans calories)
  _aRelier(r) { return (r.ingredients || []).filter(i => !i.aliment_id && !i.rayon).length; },

  _rendreListe() {
    const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const q = norm(this._recherche.trim());
    const liste = this.recettes.filter(r => (this._categorie === 'all' || r.categorie === this._categorie
        || (this._categorie === 'masquees' && !r.actif))
      && (!q || norm(r.nom).includes(q) || (r.ingredients || []).some(i => norm(i.nom).includes(q))));
    const el = document.getElementById('crListe');
    if (!liste.length) { el.innerHTML = '<div class="empty-state"><div class="empty-text">Aucune recette.</div></div>'; return; }
    el.innerHTML = `<table class="cr-table">
      <thead><tr><th data-info="Cocher pour montrer la recette aux clients">Visible</th><th>Recette</th><th>Catégorie</th><th>Portions</th><th>kcal / portion</th><th>P / G / L</th><th></th></tr></thead>
      <tbody>${liste.map(r => {
        const m = RecettesPage.catMeta(r.categorie);
        const n = this._aRelier(r);
        return `<tr onclick="window.location.hash='#coach-recette-edit?id=${r.id}'">
          <td onclick="event.stopPropagation()"><input type="checkbox" class="cr-visible" ${r.actif ? 'checked' : ''}
            onchange="CoachRecettesPage.visible('${r.id}', this.checked)"></td>
          <td><strong>${escHtml(r.nom)}</strong>${r.actif ? '' : ' <span class="cr-badge gris">Masquée</span>'}
            ${n ? ` <span class="cr-badge orange">${n} ingrédient${n > 1 ? 's' : ''} à relier</span>` : ''}</td>
          <td>${m.icon} ${escHtml(m.label)}</td>
          <td>${r.portions_base || 1}</td>
          <td><strong>${Math.round(r.base_kcal)}</strong></td>
          <td style="color:var(--gray-light)">${Math.round(r.base_proteines)} / ${Math.round(r.base_glucides)} / ${Math.round(r.base_lipides)}</td>
          <td>${r.protein_boost ? '<span class="cr-badge bleu">+ prot</span>' : ''}</td>
        </tr>`;
      }).join('')}</tbody></table>`;
  },
};

CoachRecettesPage.visible = async function (id, actif) {
  const r = this.recettes.find(x => x.id === id);
  try {
    await db.setRecetteVisible(id, actif);
    if (r) r.actif = actif;
    toast(actif ? 'Recette visible des clients' : 'Recette masquée');
  } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  this._rendreListe();
};

const CR_UNITES = ['g', 'ml', 'pièce', 'tranche', 'gousse', 'c.à.c.', 'c.à.s.', 'pincée'];

const CoachRecetteEditPage = {
  r: null,            // recette en cours de modification
  aliments: {},       // id → aliment de la base
  _recherches: {},    // résultats de recherche par champ
  _modifie: false,

  render() {
    return `
      <div class="app-header">
        <div>
          <div class="app-logo">ONE2ONE · COACH</div>
          <div class="app-title" id="creTitre">Recette</div>
        </div>
        <button class="header-btn" onclick="CoachRecetteEditPage.retour()" title="Retour">‹</button>
      </div>
      ${biblioNav('coach-recettes')}
      <div id="creContenu"><div class="spinner" style="margin-top:2rem;"></div></div>`;
  },

  async init() {
    // L'identifiant est dans l'adresse (#coach-recette-edit?id=…), pas dans Router.getParams()
    const id = new URLSearchParams(window.location.hash.split('?')[1] || '').get('id');
    this._modifie = false;
    this.aliments = {};
    try {
      if (id) {
        const toutes = await db.getRecettesCoach();
        const r = toutes.find(x => x.id === id);
        if (!r) throw new Error('Recette introuvable');
        this.r = JSON.parse(JSON.stringify(r));
        const ids = [...new Set([...(r.ingredients || []).map(i => i.aliment_id),
                                 r.protein_boost?.aliment_id].filter(Boolean))];
        (await db.getAlimentsParIds(ids)).forEach(a => { this.aliments[a.id] = a; });
      } else {
        this.r = { nom: '', categorie: 'riz', ingredients: [], preparation: '', portions_base: 1,
                   protein_boost: null, actif: true, position: 999 };
      }
      this._rendre();
    } catch (e) {
      document.getElementById('creContenu').innerHTML = `<div class="alert alert-error">${escHtml(e.message)}</div>`;
    }
  },

  retour() {
    if (this._modifie && !confirm('Quitter sans enregistrer ?')) return;
    window.location.hash = '#coach-recettes';
  },

  // ── Calculs ────────────────────────────────────────────────────────────

  // Macros d'un ingrédient (null si pas d'aliment)
  _macrosIng(i) {
    const a = i.aliment_id && this.aliments[i.aliment_id];
    if (!a) return null;
    const q = Number(i.quantite) || 0;
    let f;
    if (a.mode === 'unit') f = q;
    else if (['g', 'ml'].includes(i.unite)) f = (i.g != null && i.unite === 'ml' ? Number(i.g) : q) / 100;
    else f = (Number(i.g) || 0) / 100;
    return { kcal: a.calories * f, p: (a.proteines || 0) * f, g: (a.glucides || 0) * f, l: (a.lipides || 0) * f };
  },

  _totaux() {
    const t = { kcal: 0, p: 0, g: 0, l: 0 };
    this.r.ingredients.forEach(i => { const m = this._macrosIng(i); if (m) for (const k in t) t[k] += m[k]; });
    return t;
  },

  // Poids à saisir : unité autre que g / ml avec un aliment « pour 100 g »
  _besoinPoids(i) {
    const a = i.aliment_id && this.aliments[i.aliment_id];
    return !!a && a.mode !== 'unit' && !['g', 'ml'].includes(i.unite);
  },

  // ── Rendu ──────────────────────────────────────────────────────────────

  _rendre() {
    const r = this.r;
    document.getElementById('creTitre').textContent = r.nom || 'Nouvelle recette';
    const cats = { ...REC_CATEGORIES };
    if (r.categorie && !cats[r.categorie]) cats[r.categorie] = { icon: '🍴', label: r.categorie };
    document.getElementById('creContenu').innerHTML = `
      <div class="cre-grille">
        <div>
          <div class="card" style="margin-bottom:1rem;">
            <div class="cre-ligne">
              <div class="field" style="flex:2;min-width:220px;"><label class="field-label">Nom</label>
                <input class="input" value="${escHtml(r.nom)}" oninput="CoachRecetteEditPage.champ('nom', this.value)"></div>
              <div class="field" style="flex:1;min-width:160px;"><label class="field-label">Catégorie</label>
                <select class="input" onchange="CoachRecetteEditPage.champ('categorie', this.value)">
                  ${Object.entries(cats).map(([k, m]) => `<option value="${escHtml(k)}" ${r.categorie === k ? 'selected' : ''}>${m.icon} ${escHtml(m.label)}</option>`).join('')}
                </select></div>
              <div class="field" style="width:130px;"><label class="field-label" data-info="Nombre de portions que donnent les ingrédients ci-dessous">Portions</label>
                <input class="input" type="number" min="1" max="50" value="${r.portions_base || 1}"
                  onchange="CoachRecetteEditPage.champ('portions_base', Math.min(50, Math.max(1, parseInt(this.value) || 1)), true)"></div>
            </div>
            <label class="ag-check" style="margin-top:4px;"><input type="checkbox" ${r.actif ? 'checked' : ''}
              onchange="CoachRecetteEditPage.champ('actif', this.checked)"> Visible des clients</label>
          </div>

          <div class="card" style="margin-bottom:1rem;">
            <div class="rec-section-title">Ingrédients pour ${r.portions_base || 1} portion${(r.portions_base || 1) > 1 ? 's' : ''}
              <span style="text-transform:none;font-weight:500;letter-spacing:0;"> · aliments à cuire en poids cru</span></div>
            <div id="creIngredients"></div>
            <div class="search-wrap" style="margin-top:10px;">
              <input class="input" id="creAjout" placeholder="+ Ajouter un ingrédient : chercher un aliment…"
                oninput="CoachRecetteEditPage.chercher(this, 'ajout')" autocomplete="off">
              <div class="search-results" id="cre-sr-ajout"></div>
            </div>
            <button class="btn-link cre-lien" onclick="CoachRecetteEditPage.ajouterLibre()">+ Épice ou herbe (sans calories)</button>
          </div>

          <div class="card" style="margin-bottom:1rem;">
            <div class="rec-section-title">Option + protéines (pour 1 portion)</div>
            <div id="creBoost"></div>
          </div>

          <div class="card" style="margin-bottom:1rem;">
            <div class="rec-section-title">Préparation</div>
            <textarea class="input" rows="8" style="height:auto;" placeholder="1. …&#10;2. …"
              oninput="CoachRecetteEditPage.champ('preparation', this.value)">${escHtml(r.preparation || '')}</textarea>
          </div>
        </div>

        <div class="cre-cote">
          <div class="card card-dark" id="creMacros"></div>
          <div id="creMsg" style="margin-top:0.75rem;"></div>
          <button class="btn btn-primary" style="margin-top:0.75rem;" onclick="CoachRecetteEditPage.enregistrer()">Enregistrer</button>
          ${r.id ? `<button class="btn btn-ghost" style="margin-top:0.5rem;" onclick="CoachRecetteEditPage.dupliquer()">Dupliquer</button>
            <button class="btn btn-ghost" style="margin-top:0.25rem;color:var(--error);" onclick="CoachRecetteEditPage.supprimer()">Supprimer</button>` : ''}
        </div>
      </div>`;
    this._rendreIngredients();
    this._rendreBoost();
    this._rendreMacros();
  },

  _rendreIngredients() {
    const el = document.getElementById('creIngredients');
    const ings = this.r.ingredients;
    if (!ings.length) { el.innerHTML = '<div class="rec-aide">Aucun ingrédient pour l\'instant.</div>'; return; }
    el.innerHTML = `<table class="cre-ings"><thead><tr>
        <th>Nom affiché au client</th><th>Aliment de la base</th><th>Quantité</th><th>Unité</th><th data-info="Poids en grammes de la quantité, pour les unités autres que g / ml">≈ g</th><th>kcal</th><th></th>
      </tr></thead><tbody>${ings.map((i, k) => {
        const a = i.aliment_id && this.aliments[i.aliment_id];
        const m = this._macrosIng(i);
        const libre = !i.aliment_id;
        return `<tr>
          <td><input class="input" value="${escHtml(i.nom)}" oninput="CoachRecetteEditPage.champIng(${k}, 'nom', this.value)"></td>
          <td class="cre-aliment">
            ${libre ? `<select class="input" onchange="CoachRecetteEditPage.champIng(${k}, 'rayon', this.value)">
                ${REC_RAYONS.filter(g => g.cats.length).map(g => `<option value="${g.cats[0]}" ${g.cats.includes(i.rayon) ? 'selected' : ''}>Sans calories · ${g.label}</option>`).join('')}
              </select>`
              : `<span>${escHtml(a ? a.nom : 'Aliment introuvable')}</span>${i.rendement ? ` <span class="rec-etat" data-info="Rendement à la cuisson : 100 g cru = ${Math.round(i.rendement * 100)} g cuit">× ${String(i.rendement).replace('.', ',')}</span>` : ''}`}
            <div class="search-wrap" style="margin:4px 0 0;">
              <input class="input cre-petit" placeholder="${libre ? 'Relier à un aliment…' : 'Changer d\'aliment…'}"
                oninput="CoachRecetteEditPage.chercher(this, ${k})" autocomplete="off">
              <div class="search-results" id="cre-sr-${k}"></div>
            </div>
          </td>
          <td><input class="input" type="number" step="any" min="0" value="${i.quantite}" style="width:80px;"
            onchange="CoachRecetteEditPage.champIng(${k}, 'quantite', parseFloat(this.value) || 0, true)"></td>
          <td><select class="input" style="width:96px;" onchange="CoachRecetteEditPage.champIng(${k}, 'unite', this.value, true)">
            ${[...new Set([...CR_UNITES, i.unite])].map(u => `<option ${u === i.unite ? 'selected' : ''}>${escHtml(u)}</option>`).join('')}</select></td>
          <td>${this._besoinPoids(i) || i.unite === 'ml'
            ? `<input class="input${this._besoinPoids(i) && !i.g ? ' cre-manque' : ''}" type="number" min="0" value="${i.g ?? ''}" style="width:70px;"
                placeholder="${i.unite === 'ml' ? i.quantite : ''}" onchange="CoachRecetteEditPage.champIng(${k}, 'g', this.value === '' ? null : parseFloat(this.value), true)">`
            : ''}</td>
          <td style="white-space:nowrap;color:var(--gray);">${m ? Math.round(m.kcal) : '—'}</td>
          <td><button class="cre-x" onclick="CoachRecetteEditPage.retirer(${k})" aria-label="Retirer">×</button></td>
        </tr>`;
      }).join('')}</tbody></table>`;
  },

  _rendreBoost() {
    const b = this.r.protein_boost;
    document.getElementById('creBoost').innerHTML = b ? `
      <div class="cre-ligne" style="align-items:center;">
        <span style="flex:1;"><strong>${escHtml(b.nom)}</strong> · ${b.quantite} ${escHtml(b.unite || 'g')}
          <span style="color:var(--gray-light)">(${b.kcal} kcal, P ${b.proteines} g)</span></span>
        <input class="input" type="number" min="0" value="${b.quantite}" style="width:80px;"
          onchange="CoachRecetteEditPage.quantiteBoost(parseFloat(this.value) || 0)">
        <button class="cre-x" onclick="CoachRecetteEditPage.retirerBoost()">×</button>
      </div>` : `
      <div class="search-wrap" style="margin:0;">
        <input class="input" placeholder="Aucune option. Chercher un aliment (ex. blanc de poulet cru)…"
          oninput="CoachRecetteEditPage.chercher(this, 'boost')" autocomplete="off">
        <div class="search-results" id="cre-sr-boost"></div>
      </div>`;
  },

  _rendreMacros() {
    const t = this._totaux();
    const n = this.r.portions_base || 1;
    const manque = this.r.ingredients.filter(i => this._besoinPoids(i) && !i.g).length;
    document.getElementById('creMacros').innerHTML = `
      <div style="font-size:10px;text-transform:uppercase;letter-spacing:0.08em;opacity:0.6;text-align:center;margin-bottom:6px;">1 portion</div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;text-align:center;">
        <div><div style="font-size:22px;font-weight:700;color:var(--gold);line-height:1.1;">${Math.round(t.kcal / n)}</div><div class="macro-label">kcal</div></div>
        <div><div class="macro-val">${Math.round(t.p / n)}g</div><div class="macro-label" style="color:var(--macro-p)">Prot</div></div>
        <div><div class="macro-val">${Math.round(t.g / n)}g</div><div class="macro-label" style="color:var(--macro-g)">Gluc</div></div>
        <div><div class="macro-val">${Math.round(t.l / n)}g</div><div class="macro-label" style="color:var(--macro-l)">Lip</div></div>
      </div>
      ${n > 1 ? `<div style="font-size:11px;opacity:0.6;text-align:center;margin-top:8px;">Recette entière : ${Math.round(t.kcal)} kcal</div>` : ''}
      ${manque ? `<div style="font-size:11px;color:#FCA5A5;text-align:center;margin-top:8px;">${manque} poids à saisir (colonne ≈ g)</div>` : ''}`;
  },

  // ── Modifications ──────────────────────────────────────────────────────

  champ(k, v, rerendre) {
    this.r[k] = v;
    this._modifie = true;
    if (k === 'nom') document.getElementById('creTitre').textContent = v || 'Nouvelle recette';
    if (rerendre) this._rendre();
  },

  champIng(k, champ, v, rerendre) {
    const i = this.r.ingredients[k];
    if (!i) return;
    if (v == null) delete i[champ]; else i[champ] = v;
    this._modifie = true;
    if (rerendre) { this._rendreIngredients(); this._rendreMacros(); }
  },

  retirer(k) {
    this.r.ingredients.splice(k, 1);
    this._modifie = true;
    this._rendreIngredients();
    this._rendreMacros();
  },

  ajouterLibre() {
    this.r.ingredients.push({ nom: '', quantite: 1, unite: 'c.à.c.', rayon: 'epices' });
    this._modifie = true;
    this._rendreIngredients();
    const champs = document.querySelectorAll('#creIngredients tbody tr:last-child input');
    if (champs[0]) champs[0].focus();
  },

  // Copie dans l'ingrédient ce qui sert côté client (rayon, rendement)
  _relier(i, a) {
    this.aliments[a.id] = a;
    i.aliment_id = a.id;
    i.rayon = a.categorie || 'autre';
    if (a.rendement_cuisson) i.rendement = Number(a.rendement_cuisson); else delete i.rendement;
  },

  async chercher(input, cible) {
    const q = input.value.trim();
    const box = document.getElementById('cre-sr-' + cible);
    if (!box) return;
    if (q.length < 2) { box.classList.remove('show'); return; }
    const res = await db.searchAliments(q);
    if (input.value.trim() !== q) return;
    this._recherches[cible] = res;
    box.innerHTML = res.length ? res.map((a, n) => `
      <div class="search-item" onclick="CoachRecetteEditPage.choisir('${cible}', ${n})">
        <div class="search-item-name">${escHtml(a.nom)}${a.rendement_cuisson ? ' <span class="rec-etat">à cuire</span>' : ''}</div>
        <div class="search-item-macros">${a.calories} kcal ${a.mode === 'unit' ? '/ pièce' : '/ 100 g'} · P ${a.proteines} · G ${a.glucides} · L ${a.lipides}</div>
      </div>`).join('') : '<div class="search-item"><div class="search-item-macros">Aucun aliment trouvé</div></div>';
    box.classList.add('show');
    setTimeout(() => document.addEventListener('click', function fermer(e) {
      if (!box.contains(e.target) && e.target !== input) { box.classList.remove('show'); document.removeEventListener('click', fermer); }
    }), 50);
  },

  choisir(cible, n) {
    const a = (this._recherches[cible] || [])[n];
    if (!a) return;
    this._modifie = true;
    if (cible === 'boost') {
      this.aliments[a.id] = a;
      this.r.protein_boost = { aliment_id: a.id, nom: a.nom.replace(/\s+\(.*\)$/, ''), quantite: a.mode === 'unit' ? 1 : 50,
                               unite: a.mode === 'unit' ? 'pièce' : 'g', rayon: a.categorie || 'autre',
                               ...(a.rendement_cuisson ? { rendement: Number(a.rendement_cuisson) } : {}) };
      this._calculerBoost();
      this._rendreBoost();
      return;
    }
    if (cible === 'ajout') {
      const i = { nom: a.nom.replace(/\s+(crue?s?|cuite?s?)$/i, '').replace(/\s+\(.*\)$/, ''),
                  quantite: a.mode === 'unit' ? 1 : 100, unite: a.mode === 'unit' ? 'pièce' : this._estLiquide(a) ? 'ml' : 'g' };
      this._relier(i, a);
      this.r.ingredients.push(i);
      document.getElementById('creAjout').value = '';
    } else {
      const i = this.r.ingredients[cible];
      if (!i) return;
      this._relier(i, a);
      if (!i.nom) i.nom = a.nom;
      if (a.mode === 'unit' && ['g', 'ml'].includes(i.unite)) { i.unite = 'pièce'; i.quantite = 1; }
    }
    this._rendreIngredients();
    this._rendreMacros();
  },

  // Règle de Benjamin : liquide = ml, se compte = pièces, le reste = g
  _estLiquide(a) {
    return /^(lait|boisson|huile|cr[èe]me fra[iî]che|b[ée]chamel|vinaigrette|sauce soja|sirop|jus|bi[èe]re|vin )/i.test(a.nom || '');
  },

  // Macros de l'option protéines, depuis l'aliment
  _calculerBoost() {
    const b = this.r.protein_boost;
    const a = b && b.aliment_id && this.aliments[b.aliment_id];
    if (!a) return;
    const f = a.mode === 'unit' ? b.quantite : b.quantite / 100;
    const r1 = x => Math.round(x * 10) / 10;
    Object.assign(b, { kcal: Math.round(a.calories * f), proteines: r1((a.proteines || 0) * f),
                       glucides: r1((a.glucides || 0) * f), lipides: r1((a.lipides || 0) * f) });
  },

  async quantiteBoost(q) {
    const b = this.r.protein_boost;
    if (!b) return;
    // Ancienne option sans aliment relié : proportion des valeurs connues
    if (!b.aliment_id && b.quantite > 0) {
      const f = q / b.quantite;
      ['kcal', 'proteines', 'glucides', 'lipides'].forEach(k => { b[k] = Math.round((b[k] || 0) * f * 10) / 10; });
      b.kcal = Math.round(b.kcal);
    }
    b.quantite = q;
    this._calculerBoost();
    this._modifie = true;
    this._rendreBoost();
  },

  retirerBoost() {
    this.r.protein_boost = null;
    this._modifie = true;
    this._rendreBoost();
  },

  // ── Enregistrement ─────────────────────────────────────────────────────

  _verifier() {
    const r = this.r;
    if (!r.nom.trim()) return 'Donne un nom à la recette.';
    if (!r.ingredients.length) return 'Ajoute au moins un ingrédient.';
    if (r.ingredients.some(i => !String(i.nom || '').trim())) return 'Chaque ingrédient doit avoir un nom.';
    if (r.ingredients.some(i => !(Number(i.quantite) > 0))) return 'Chaque ingrédient doit avoir une quantité.';
    if (r.ingredients.some(i => i.aliment_id && !this.aliments[i.aliment_id])) return 'Un aliment relié n\'existe plus : choisis-en un autre.';
    if (r.ingredients.some(i => this._besoinPoids(i) && !(Number(i.g) > 0))) return 'Indique le poids (≈ g) des ingrédients comptés en pièces, tranches ou cuillères.';
    if (!(this._totaux().kcal > 0)) return 'La recette n\'a aucune calorie : relie les ingrédients à des aliments.';
    return null;
  },

  async enregistrer() {
    const msg = document.getElementById('creMsg');
    const err = this._verifier();
    if (err) { msg.innerHTML = `<div class="alert alert-error">${escHtml(err)}</div>`; return; }
    const r = this.r;
    const t = this._totaux();
    const n = r.portions_base || 1;
    // Rendement et rayon à jour depuis la base
    r.ingredients.forEach(i => { const a = i.aliment_id && this.aliments[i.aliment_id]; if (a) this._relier(i, a); i.nom = i.nom.trim(); });
    Object.assign(r, { nom: r.nom.trim(), base_kcal: Math.round(t.kcal / n), base_proteines: Math.round(t.p / n),
                       base_glucides: Math.round(t.g / n), base_lipides: Math.round(t.l / n) });
    try {
      const sauvee = await db.saveRecette(r);
      this._modifie = false;
      if (typeof RecettesPage !== 'undefined') RecettesPage._cache = null;
      toast('Recette enregistrée');
      if (!r.id) { this.r = sauvee; history.replaceState(null, '', '#coach-recette-edit?id=' + sauvee.id); }
      else this.r = JSON.parse(JSON.stringify(sauvee));
      this._rendre();
    } catch (e) {
      msg.innerHTML = `<div class="alert alert-error">${escHtml(e.message)}</div>`;
    }
  },

  async dupliquer() {
    if (this._modifie && !confirm('Les modifications non enregistrées ne seront pas copiées. Continuer ?')) return;
    try {
      const copie = JSON.parse(JSON.stringify(this.r));
      delete copie.id;
      copie.nom = copie.nom + ' (copie)';
      copie.actif = false;
      const sauvee = await db.saveRecette(copie);
      toast('Copie créée (masquée aux clients)');
      window.location.hash = '#coach-recette-edit?id=' + sauvee.id;
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  },

  async supprimer() {
    if (!confirm(`Supprimer définitivement « ${this.r.nom} » ?\nElle disparaîtra aussi de « Ma semaine » des clients qui l'avaient choisie. Pour la cacher seulement, décoche « Visible des clients ».`)) return;
    try {
      await db.supprimerRecette(this.r.id);
      this._modifie = false;
      toast('Recette supprimée');
      window.location.hash = '#coach-recettes';
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  },
};

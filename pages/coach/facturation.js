// APEX APP — Gérant : facturation du mois
// Une ligne par client : abonnement + séances facturées × prix par séance.
// Séances facturées = coachings présents dans l'agenda ce mois-ci (un créneau
// supprimé n'est pas facturé, une annulation tardive reste dans l'agenda) :
//   consommation → tous ; mixte → seulement « en plus » ; abonnement → aucun.
// Séance en duo = un autre client a un coaching avec le même coach à la même heure :
// comptée au prix duo du client (facturation_clients.prix_seance_duo), sinon au prix par séance.
// Montants calculés avec les tarifs actuels des clients (pas d'historique figé).

const CoachFacturationPage = {
  mois: null,          // Date du 1er du mois affiché

  render() {
    document.body.classList.add('coach-wide');
    return `
      <div class="app-header">
        <div>
          <div class="app-logo">ONE2ONE · GÉRANT</div>
          <div class="app-title">Facturation du mois</div>
        </div>
      </div>
      <div class="fa-mois">
        <button class="btn btn-secondary btn-small" onclick="CoachFacturationPage.changerMois(-1)">‹</button>
        <span id="faMois"></span>
        <button class="btn btn-secondary btn-small" onclick="CoachFacturationPage.changerMois(1)">›</button>
      </div>
      <div id="faContent"><div class="spinner" style="margin-top:2rem;"></div></div>
      <div id="faModal"></div>`;
  },

  init() {
    const me = Router.userProfile;
    if (!me || me.role !== 'coach' || !me.is_gerant) { window.location.hash = '#coach-accueil'; return; }
    const auj = new Date();
    this.mois = new Date(auj.getFullYear(), auj.getMonth(), 1);
    this._charger();
  },

  changerMois(sens) {
    this.mois = new Date(this.mois.getFullYear(), this.mois.getMonth() + sens, 1);
    this._charger();
  },

  async _charger() {
    const jeton = this._jeton = {};
    const debut = this.mois;
    const fin = new Date(debut.getFullYear(), debut.getMonth() + 1, 1);
    const titre = debut.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    document.getElementById('faMois').textContent = titre.charAt(0).toUpperCase() + titre.slice(1);
    document.getElementById('faContent').innerHTML = '<div class="spinner" style="margin-top:2rem;"></div>';
    try {
      const [clients, factus, formules, coachings, suppressions, coachs, prelevements] = await Promise.all([
        db.getClientsFacturation(), db.getFacturationsClients(), db.getFormules(),
        db.getCoachingsPeriode(debut.toISOString(), fin.toISOString()),
        db.getSuppressionsPeriode(debut.toISOString(), fin.toISOString()),
        db.getCoachs(),
        db.getPrelevements(this._moisCle() + '-01').catch(() => []),
      ]);
      if (jeton !== this._jeton) return;
      this._d = { clients, factus, formules, coachings, suppressions, coachs, prelevements, debut, fin };
      this._render(this._d);
      this._etatsStripe(jeton);
      this._actualiserPrelevements(jeton);
    } catch (e) {
      if (jeton !== this._jeton) return;
      document.getElementById('faContent').innerHTML = '<div class="alert alert-error">' + escHtml(e.message) + '</div>';
    }
  },

  _lignes({ clients, factus, formules, coachings, fin }) {
    const maintenant = new Date();
    const finMois = new Date(fin.getTime() - 864e5).toLocaleDateString('sv-SE');
    const factuPar = new Map(factus.map(f => [f.client_id, f]));
    const formulePar = new Map(formules.map(f => [f.id, f]));
    const seancesPar = new Map();
    const parCreneau = new Map();   // coach + heure → clients (2 ou plus = duo)
    for (const c of coachings) {
      const k = c.coach_id + '|' + new Date(c.debut).getTime();
      if (!parCreneau.has(k)) parCreneau.set(k, new Set());
      parCreneau.get(k).add(c.client_id);
    }
    const enDuo = c => parCreneau.get(c.coach_id + '|' + new Date(c.debut).getTime()).size > 1;
    for (const c of coachings) {
      if (!seancesPar.has(c.client_id)) seancesPar.set(c.client_id, []);
      seancesPar.get(c.client_id).push(c);
    }
    const lignes = [], aCompleter = [];
    for (const cl of clients) {
      const f = factuPar.get(cl.id) || {};
      const toutes = seancesPar.get(cl.id) || [];
      const mode = cl.mode_facturation || '';
      const avecAbo = (mode === 'abonnement' || mode === 'mixte') && cl.actif !== false;
      const aboPrincipal = avecAbo && (!f.debut_abonnement || f.debut_abonnement <= finMois);
      // Abonnements en plus (ex. individuel + duo) : comptés à partir de leur date de début
      const suppl = avecAbo ? (f.abonnements_suppl || []).filter(a => !a.debut || a.debut <= finMois) : [];
      const abo = aboPrincipal || suppl.length > 0;
      const facturees = mode === 'consommation' ? toutes : mode === 'mixte' ? toutes.filter(c => c.en_plus) : [];
      const nom = `${cl.prenom || ''} ${cl.nom || ''}`.trim() || 'Client';
      if (!mode) {
        if (cl.actif !== false || toutes.length) aCompleter.push({ cl, nom, raison: 'Mode de facturation pas choisi', nb: toutes.length });
        continue;
      }
      if (!abo && !facturees.length) continue;
      const manque = [((aboPrincipal && f.montant_abonnement == null) || suppl.some(a => a.montant == null)) && 'montant par mois',
                      facturees.length && f.prix_seance == null && 'prix par séance'].filter(Boolean);
      if (manque.length) { aCompleter.push({ cl, nom, raison: 'Manque : ' + manque.join(', '), nb: toutes.length }); continue; }
      const parties = [aboPrincipal && { nom: formulePar.get(f.formule_id)?.nom, montant: Number(f.montant_abonnement) },
        ...suppl.map(a => ({ nom: formulePar.get(a.formule_id)?.nom, montant: Number(a.montant) }))].filter(Boolean);
      const montantAbo = parties.reduce((t, x) => t + x.montant, 0);
      const detailAbo = parties.length > 1 ? parties.map(x => `${x.nom ? x.nom + ' ' : ''}${euros(x.montant)}`).join(' + ') : '';
      const prix = Number(f.prix_seance || 0);
      const prixDuo = f.prix_seance_duo != null ? Number(f.prix_seance_duo) : prix;
      const nbDuo = facturees.filter(enDuo).length, nbSolo = facturees.length - nbDuo;
      const montantSeances = nbSolo * prix + nbDuo * prixDuo;
      const detail = [nbSolo && `${nbSolo} × ${euros(prix)}`, nbDuo && `${nbDuo} duo × ${euros(prixDuo)}`].filter(Boolean).join(' + ');
      lignes.push({
        cl, nom, mode, formule: parties.map(x => x.nom).filter(Boolean).join(' + ') || formulePar.get(f.formule_id)?.nom, montantAbo, abo, detailAbo,
        nb: facturees.length, aVenir: facturees.filter(c => new Date(c.debut) > maintenant).length,
        incluses: mode === 'abonnement' ? toutes.length : mode === 'mixte' ? toutes.length - facturees.length : 0,
        prix, prixDuo, nbSolo, nbDuo, detail, montantSeances, total: montantAbo + montantSeances,
      });
    }
    return { lignes, aCompleter };
  },

  // Liste « À compléter » : recherche par nom (sans tenir compte des accents ni des majuscules)
  _sansAccents(t) {
    return (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  },

  filtrerACompleter(q) {
    const mots = this._sansAccents(q).split(/\s+/).filter(Boolean);
    let n = 0;
    document.querySelectorAll('.fa-acompleter').forEach(el => {
      const ok = mots.every(m => el.dataset.nom.includes(m));
      el.classList.toggle('hidden', !ok);
      if (ok) n++;
    });
    document.querySelector('.fa-aucun')?.classList.toggle('hidden', n > 0);
  },

  // ── Prélèvement des séances (étape 6b-2) ──────────────────────────────────
  _moisCle() {
    return `${this.mois.getFullYear()}-${String(this.mois.getMonth() + 1).padStart(2, '0')}`;
  },

  _moisTermine() {
    const auj = new Date();
    return this.mois < new Date(auj.getFullYear(), auj.getMonth(), 1);
  },

  // Prélèvement qui compte pour ce client : réussi ou en cours d'abord, sinon le dernier refus
  _prelev(clientId) {
    const siens = (this._d?.prelevements || []).filter(p => p.client_id === clientId);
    return siens.find(p => p.statut !== 'refuse') || siens[0] || null;
  },

  _cellulePrelev(l) {
    if (!l.montantSeances) return '';
    const p = this._prelev(l.cl.id);
    const date = iso => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    if (p?.statut === 'reussi') return `<span class="cf-statut ok">✓ Prélevé ${euros(p.montant)}</span><div class="fa-sous">le ${date(p.maj_le)}</div>`;
    if (p?.statut === 'en_cours') return `<span class="cf-statut">⏳ En cours ${euros(p.montant)}</span><div class="fa-sous">prélèvement bancaire, quelques jours</div>`;
    if (p?.statut === 'refuse') {
      const lienValide = p.lien_url && new Date(p.lien_expire) > new Date();
      return `<span class="cf-statut ko">Refusé ${euros(p.montant)}</span>
        <div class="fa-sous">${escHtml(p.erreur || '')}</div>
        <div class="fa-prelev-actions">
          ${lienValide ? `<button class="btn btn-secondary btn-small" onclick="CoachFacturationPage.copierLien('${p.id}')">📋 Copier le lien</button>`
            : `<button class="btn btn-secondary btn-small" onclick="CoachFacturationPage.nouveauLien('${p.id}')">🔗 Nouveau lien</button>`}
          <button class="btn btn-secondary btn-small" onclick="CoachFacturationPage.ouvrirPrelever('${l.cl.id}')">Réessayer</button>
        </div>`;
    }
    if (!this._moisTermine()) return '<span class="fa-sous">après la fin du mois</span>';
    if (!this._cus(l.cl.id)) return '<span class="fa-sous">pas relié à Stripe</span>';
    return `<button class="btn btn-primary btn-small" onclick="CoachFacturationPage.ouvrirPrelever('${l.cl.id}')">Prélever ${euros(l.montantSeances)}</button>`;
  },

  _majCellule(clientId) {
    const l = (this._lignesAffichees || []).find(x => x.cl.id === clientId);
    const td = document.getElementById('faPr_' + clientId);
    if (l && td) td.innerHTML = this._cellulePrelev(l);
  },

  _remplacerPrelev(p) {
    const liste = this._d.prelevements.filter(x => x.id !== p.id);
    this._d.prelevements = [p, ...liste].sort((a, b) => b.cree_le.localeCompare(a.cree_le));
    this._majCellule(p.client_id);
  },

  // Prélèvements bancaires en cours ou liens envoyés : relire leur état dans Stripe
  async _actualiserPrelevements(jeton) {
    const ids = this._d.prelevements
      .filter(p => (p.statut === 'en_cours' && p.stripe_payment_intent) || (p.statut === 'refuse' && p.lien_session))
      .map(p => p.id);
    if (!ids.length) return;
    try {
      const lignes = await db.stripe('actualiser', { ids });
      if (jeton !== this._jeton) return;
      lignes.forEach(p => this._remplacerPrelev(p));
    } catch (e) { /* l'état sera relu à la prochaine ouverture */ }
  },

  ouvrirPrelever(clientId) {
    const l = this._lignesAffichees.find(x => x.cl.id === clientId);
    if (!l || !this._moisTermine()) return;
    const titre = this.mois.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
    document.getElementById('faModal').innerHTML = `
      <div class="modal-overlay" onclick="if (event.target === this) CoachFacturationPage.fermerModal()">
        <div class="modal fa-modal">
          <div class="modal-title">Prélever ${escHtml(l.nom)}
            <button class="modal-close" onclick="CoachFacturationPage.fermerModal()">×</button>
          </div>
          <div class="cf-aide" style="font-size:13px;">Séances de ${titre} : ${l.detail} = <b>${euros(l.montantSeances)}</b>${l.mode === 'mixte' ? ' (séances « en plus » seulement, l\'abonnement est prélevé par Stripe)' : ''}</div>
          <div class="field" style="max-width:220px;">
            <label class="field-label">Montant à prélever (€)</label>
            <input class="input" id="faMontant" type="number" min="0.5" step="0.01" value="${l.montantSeances}"
              oninput="document.getElementById('faGo').textContent = 'Prélever ' + (Number(this.value) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })">
          </div>
          <div class="field">
            <label class="field-label">Intitulé du prélèvement</label>
            <input class="input" id="faLibelle" maxlength="200" value="${escHtml(this._libellePropose(l))}">
            <div class="cf-aide">Visible dans Stripe et sur le reçu envoyé au client.</div>
          </div>
          <div class="cf-aide">La carte enregistrée dans Stripe est débitée tout de suite, et le client reçoit un reçu par email. Si elle est refusée, l'app crée un lien de paiement à lui envoyer.</div>
          <div id="faModalMsg"></div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
            <button class="btn btn-secondary btn-small" onclick="CoachFacturationPage.fermerModal()">Annuler</button>
            <button class="btn btn-primary btn-small" id="faGo" onclick="CoachFacturationPage.prelever('${clientId}')">Prélever ${euros(l.montantSeances)}</button>
          </div>
        </div>
      </div>`;
  },

  // Intitulé proposé dans la fenêtre « Prélever » : celui que le gérant a tapé la dernière
  // fois pour ce client (facturation_clients.libelle_prelevement, gardé avec {mois} et
  // {detail} à la place du mois et du détail des séances), sinon l'intitulé par défaut
  _moisTexte() {
    return this.mois.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  },

  _libelleDefaut(l) {
    return `ONE2ONE · Séances ${this._moisTexte()} (${l.detail})`;
  },

  _libellePropose(l) {
    const modele = (this._d.factus.find(f => f.client_id === l.cl.id) || {}).libelle_prelevement;
    return modele ? modele.replaceAll('{mois}', this._moisTexte()).replaceAll('{detail}', l.detail) : this._libelleDefaut(l);
  },

  // Intitulé tapé → modèle gardé pour les mois suivants (rien si c'est l'intitulé par défaut)
  async _garderLibelle(l, libelle) {
    const f = this._d.factus.find(x => x.client_id === l.cl.id);
    const modele = libelle === this._libelleDefaut(l) ? null
      : libelle.split(this._moisTexte()).join('{mois}').split(l.detail).join('{detail}');
    if ((f?.libelle_prelevement || null) === modele) return;
    try {
      const enr = await db.saveFacturationClient(l.cl.id, { libelle_prelevement: modele });
      if (f) f.libelle_prelevement = modele; else this._d.factus.push(enr);
    } catch (e) { /* le prélèvement est fait ; l'intitulé sera retapé la prochaine fois */ }
  },

  fermerModal() { document.getElementById('faModal').innerHTML = ''; },

  async prelever(clientId) {
    const l = this._lignesAffichees.find(x => x.cl.id === clientId);
    const montant = Math.round(Number(document.getElementById('faMontant').value) * 100) / 100;
    const msg = document.getElementById('faModalMsg');
    if (!(montant > 0)) { msg.innerHTML = '<div class="alert alert-error">Montant invalide.</div>'; return; }
    const libelle = document.getElementById('faLibelle').value.replace(/\s+/g, ' ').trim() || this._libelleDefaut(l);
    const bouton = document.getElementById('faGo');
    bouton.disabled = true;
    bouton.textContent = 'Prélèvement…';
    try {
      const p = await db.stripe('prelever', {
        client_id: clientId, mois: this._moisCle(), montant,
        libelle,
      });
      this._garderLibelle(l, libelle);
      this._remplacerPrelev(p);
      if (p.statut === 'reussi') { this.fermerModal(); toast(`${euros(p.montant)} prélevés`, 'success'); }
      else if (p.statut === 'en_cours') { this.fermerModal(); toast('Prélèvement bancaire lancé (quelques jours)', 'success'); }
      else this._afficherRefus(p);
    } catch (e) {
      msg.innerHTML = '<div class="alert alert-error">' + escHtml(e.message) + '</div>';
      bouton.disabled = false;
      bouton.textContent = 'Prélever ' + euros(montant);
      // Un refus a pu être noté : relire les prélèvements du mois
      db.getPrelevements(this._moisCle() + '-01').then(liste => { this._d.prelevements = liste; this._majCellule(clientId); }).catch(() => {});
    }
  },

  _afficherRefus(p) {
    document.querySelector('#faModal .modal').innerHTML = `
      <div class="modal-title">Paiement refusé
        <button class="modal-close" onclick="CoachFacturationPage.fermerModal()">×</button>
      </div>
      <div class="alert alert-error">${escHtml(p.erreur || 'Paiement refusé')}</div>
      ${p.lien_url ? `
        <div class="cf-aide" style="font-size:13px;margin-top:10px;">Envoie ce lien à ${escHtml(p.client_nom || 'ton client')} (WhatsApp, SMS…). Il paie ${euros(p.montant)} en ligne et sa nouvelle carte est enregistrée pour les prochaines fois. Le lien est valable 24 h ; ensuite, « 🔗 Nouveau lien ».</div>
        <input class="input" readonly value="${escHtml(p.lien_url)}" onclick="this.select()">
        <div style="display:flex;justify-content:flex-end;margin-top:12px;">
          <button class="btn btn-primary btn-small" onclick="CoachFacturationPage.copierLien('${p.id}')">📋 Copier le lien</button>
        </div>` : ''}`;
  },

  async copierLien(id) {
    const p = this._d.prelevements.find(x => x.id === id);
    if (!p?.lien_url) return;
    try { await navigator.clipboard.writeText(p.lien_url); toast('Lien copié', 'success'); }
    catch (e) { prompt('Copie ce lien :', p.lien_url); }
  },

  async nouveauLien(id) {
    try {
      const p = await db.stripe('nouveau_lien', { id });
      this._remplacerPrelev(p);
      document.getElementById('faModal').innerHTML = '<div class="modal-overlay" onclick="if (event.target === this) CoachFacturationPage.fermerModal()"><div class="modal fa-modal"></div></div>';
      this._afficherRefus(p);
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  },

  _cus(clientId) {
    return (this._d?.factus || []).find(f => f.client_id === clientId)?.stripe_customer_id || null;
  },

  // Colonne Stripe : carte enregistrée ? abonnement Stripe à jour ? (lecture seule)
  async _etatsStripe(jeton) {
    const cellules = [...document.querySelectorAll('.fa-stripe')];
    const parCus = new Map();
    cellules.forEach(td => { const cus = this._cus(td.dataset.client); if (cus) parCus.set(td, cus); });
    if (!parCus.size) return;
    try {
      const etats = await db.stripe('etats', { customers: [...new Set(parCus.values())] });
      if (jeton !== this._jeton) return;
      for (const [td, cus] of parCus) {
        const e = etats[cus];
        if (!e) { td.innerHTML = '<span class="fa-sous">introuvable</span>'; continue; }
        const mode = this._d.clients.find(c => c.id === td.dataset.client)?.mode_facturation;
        const carte = e.moyen ? etatCarte(e.moyen.expire) : '';
        const morceaux = [!e.moyen ? '<span class="cf-statut ko">Pas de carte</span>'
          : `<span class="cf-statut ${carte ? 'ko' : 'ok'}">${e.moyen.type === 'link' ? '🔗 Link' : `💳 ···· ${escHtml(e.moyen.fin || '')}`}${carte === 'expiree' ? ' expirée' : carte === 'bientot' ? ' expire ce mois-ci' : ''}</span>`];
        if (mode === 'abonnement' || mode === 'mixte') {
          morceaux.push(e.abonnements.length
            ? e.abonnements.map(a => `<span class="cf-statut ${STRIPE_ABO_OK.includes(a.statut) ? 'ok' : 'ko'}">Abo ${(STRIPE_ABO[a.statut] || a.statut).toLowerCase()}</span>`).join(' ')
            : '<span class="cf-statut ko">Pas d\'abo Stripe</span>');
        }
        td.innerHTML = morceaux.join(' ');
      }
    } catch (e) {
      if (jeton !== this._jeton) return;
      parCus.forEach((_, td) => { td.innerHTML = '<span class="fa-sous">erreur</span>'; });
      toast('Stripe : ' + e.message, 'error');
    }
  },

  // Propose de relier les clients pas encore reliés dont l'email est celui d'un seul client Stripe
  async relierParEmail() {
    const zone = document.getElementById('faRelier');
    zone.innerHTML = '<div class="spinner"></div>';
    try {
      if (!_stripeClients) _stripeClients = await db.stripe('clients');
      const pris = new Set(this._d.factus.map(f => f.stripe_customer_id).filter(Boolean));
      const parEmail = new Map();
      _stripeClients.forEach(x => { if (x.email) parEmail.set(x.email, [...(parEmail.get(x.email) || []), x]); });
      const propositions = [], doublons = [];
      for (const cl of this._d.clients) {
        if (this._cus(cl.id)) continue;
        const email = (cl.email || '').toLowerCase();
        const trouves = (parEmail.get(email) || []).filter(x => !pris.has(x.id));
        if (trouves.length === 1) propositions.push({ cl, x: trouves[0] });
        else if (trouves.length > 1) doublons.push(cl);
      }
      this._propositions = propositions;
      const nom = cl => escHtml(`${cl.prenom || ''} ${cl.nom || ''}`.trim() || 'Client');
      zone.innerHTML = `
        <div class="card fa-relier">
          ${propositions.length ? `
            <div class="cf-bloc-titre">${propositions.length} client${propositions.length > 1 ? 's' : ''} trouvé${propositions.length > 1 ? 's' : ''} dans Stripe avec le même email</div>
            ${propositions.map((p, i) => `
              <label class="fa-relier-ligne"><input type="checkbox" checked data-i="${i}">
                <span class="fa-nom">${nom(p.cl)}</span>
                <span class="fa-sous">→ Stripe : ${escHtml(p.x.nom || '(sans nom)')} · ${escHtml(p.x.email)}</span></label>`).join('')}
            <button class="btn btn-primary btn-small" style="margin-top:8px;" onclick="CoachFacturationPage.confirmerRelier()">Relier les clients cochés</button>`
          : '<div class="cf-aide">Aucun nouveau client à relier par email.</div>'}
          ${doublons.length ? `<div class="cf-aide">Plusieurs clients Stripe ont le même email que : ${doublons.map(nom).join(', ')}. Relie-les depuis leur fiche › Facturation.</div>` : ''}
          <div class="cf-aide">Les autres (email différent dans Stripe, clients du studio sans email) se relient un par un depuis leur fiche › Facturation.</div>
        </div>`;
    } catch (e) {
      zone.innerHTML = '<div class="alert alert-error">' + escHtml(e.message) + '</div>';
    }
  },

  async confirmerRelier() {
    const choisis = [...document.querySelectorAll('.fa-relier input:checked')].map(c => this._propositions[+c.dataset.i]);
    if (!choisis.length) return;
    let ok = 0;
    const erreurs = [];
    for (const p of choisis) {
      try { await db.relierStripe(p.cl.id, p.x.id); ok++; }
      catch (e) { erreurs.push(`${p.cl.prenom || ''} ${p.cl.nom || ''} : ${e.message}`); }
    }
    toast(`${ok} client${ok > 1 ? 's' : ''} relié${ok > 1 ? 's' : ''} à Stripe`, ok ? 'success' : 'error');
    if (erreurs.length) alert('Pas relié :\n' + erreurs.join('\n'));
    this._charger();
  },

  _render(d) {
    const { lignes, aCompleter } = this._lignes(d);
    this._lignesAffichees = lignes;
    const modes = { abonnement: 'Abonnement', consommation: 'Consommation', mixte: 'Mixte' };
    const total = lignes.reduce((s, l) => s + l.total, 0);
    const totalAbo = lignes.reduce((s, l) => s + l.montantAbo, 0);
    const totalSeances = lignes.reduce((s, l) => s + l.montantSeances, 0);
    const aVenir = lignes.reduce((s, l) => s + l.aVenir, 0);
    const fiche = id => `Router.navigate('coach-client-facturation',{clientId:'${id}'})`;
    const coachNom = id => { const c = d.coachs.find(x => x.id === id); return c ? (c.prenom || c.nom || '') : ''; };
    const heure = iso => new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

    document.getElementById('faContent').innerHTML = `
      <div class="fa-totaux">
        <div class="fa-total"><div class="fa-total-val">${euros(total)}</div><div class="fa-total-lib">Total du mois</div></div>
        <div class="fa-total"><div class="fa-total-val">${euros(totalAbo)}</div><div class="fa-total-lib">Abonnements</div></div>
        <div class="fa-total"><div class="fa-total-val">${euros(totalSeances)}</div><div class="fa-total-lib">Séances à la consommation</div></div>
      </div>
      ${aVenir ? `<div class="cf-aide" style="margin-bottom:10px;">Dont ${aVenir} séance${aVenir > 1 ? 's' : ''} encore à venir ce mois-ci (comptée${aVenir > 1 ? 's' : ''} comme prévue${aVenir > 1 ? 's' : ''}).</div>` : ''}

      <div class="fa-stripe-barre">
        <button class="btn btn-secondary btn-small" onclick="CoachFacturationPage.relierParEmail()">🔗 Relier les clients à Stripe par leur email</button>
        <div id="faRelier"></div>
      </div>
      <div class="card" style="padding:0;overflow-x:auto;">
        <table class="fa-table">
          <thead><tr><th>Client</th><th>Mode</th><th>Stripe</th><th class="num">Abonnement</th><th class="num">Séances</th><th class="num">Total</th><th>Prélèvement des séances</th></tr></thead>
          <tbody>
            ${lignes.map(l => `
              <tr class="fa-ligne" onclick="${fiche(l.cl.id)}">
                <td><div class="fa-nom">${escHtml(l.nom)}</div>${l.cl.actif === false ? '<div class="fa-sous">inactif</div>' : ''}</td>
                <td>${modes[l.mode]}${l.formule ? `<div class="fa-sous">${escHtml(l.formule)}</div>` : ''}</td>
                <td class="fa-stripe" data-client="${l.cl.id}">${this._cus(l.cl.id) ? '<span class="fa-sous">…</span>' : '<span class="fa-sous">non relié</span>'}</td>
                <td class="num">${l.abo ? euros(l.montantAbo) : '—'}${l.detailAbo ? `<div class="fa-sous">${escHtml(l.detailAbo)}</div>` : ''}${l.incluses ? `<div class="fa-sous">${l.incluses} séance${l.incluses > 1 ? 's' : ''} incluse${l.incluses > 1 ? 's' : ''}</div>` : ''}</td>
                <td class="num">${l.nb ? `${l.detail}<div class="fa-sous">${euros(l.montantSeances)}${l.aVenir ? ` · ${l.aVenir} à venir` : ''}</div>` : '—'}</td>
                <td class="num fa-tot">${euros(l.total)}</td>
                <td class="fa-prelev" id="faPr_${l.cl.id}" onclick="event.stopPropagation()">${this._cellulePrelev(l)}</td>
              </tr>`).join('') || '<tr><td colspan="7" class="fo-vide">Rien à facturer ce mois-ci.</td></tr>'}
          </tbody>
        </table>
      </div>

      ${aCompleter.length ? `
        <details class="card fa-details" ${aCompleter.some(a => a.nb) ? 'open' : ''}>
          <summary>À compléter (${aCompleter.length})${aCompleter.some(a => a.nb) ? ` · dont ${aCompleter.filter(a => a.nb).length} avec des séances ce mois-ci` : ''}</summary>
          <input class="input fa-recherche" type="search" placeholder="🔎 Chercher un client…"
            oninput="CoachFacturationPage.filtrerACompleter(this.value)" onclick="event.stopPropagation()">
          ${aCompleter.sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { sensitivity: 'base' })).map(a => `
            <div class="fa-acompleter" data-nom="${escHtml(this._sansAccents(a.nom))}" onclick="${fiche(a.cl.id)}">
              <span class="fa-nom">${escHtml(a.nom)}</span>
              <span class="fa-sous">${a.raison}${a.nb ? ` · ${a.nb} séance${a.nb > 1 ? 's' : ''} ce mois-ci` : ''}</span>
            </div>`).join('')}
          <div class="cf-aide fa-aucun hidden">Aucun client trouvé.</div>
        </details>` : ''}

      <details class="card fa-details">
        <summary>Créneaux supprimés du mois (${d.suppressions.length})</summary>
        ${d.suppressions.length ? `<table class="fa-table">
          <thead><tr><th>Séance prévue</th><th>Client</th><th>Coach</th><th>Supprimé</th></tr></thead>
          <tbody>${d.suppressions.map(s => `
            <tr><td>${heure(s.debut)}</td><td>${escHtml(s.client_nom || '—')}</td><td>${escHtml(coachNom(s.coach_id))}</td>
              <td>${heure(s.supprime_le)}${s.supprime_par ? ` par ${escHtml(coachNom(s.supprime_par) || '—')}` : ''}</td></tr>`).join('')}
          </tbody></table>` : '<div class="fo-vide">Aucun créneau supprimé ce mois-ci.</div>'}
      </details>`;
  },
};

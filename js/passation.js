// APEX APP — Notes de passation (« 📌 À savoir pour le prochain coaching »)
// Faits marquants laissés d'un coach à l'autre, jamais visibles du client.
// Affichées sur tous les plans d'un client : grille du studio (seance-studio.js) et
// plan cardio du client (cardio-plan.js). La page met un <div id="notesPassation">
// et appelle NotesPassation.charger(clientId) ; si elle refait son affichage, elle
// remet NotesPassation.html dans ce div. Repliée par défaut (les clients voient
// souvent l'écran), choix mémorisé dans ce navigateur (localStorage.passationOuverte).
const NotesPassation = {
  clientId: null,
  html: '',
  _coachs: null,

  async charger(clientId) {
    if (this.clientId !== clientId) this.html = '';
    this.clientId = clientId;
    const zone = () => document.getElementById('notesPassation');
    try {
      const [notes, coachs] = await Promise.all([db.getNotesPassation(clientId), this._coachs || db.getCoachs()]);
      this._coachs = coachs;
      if (this.clientId !== clientId) return;
      const nom = id => coachs.find(c => c.id === id)?.prenom || 'Coach';
      const date = d => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
      let ouverte = false;
      try { ouverte = localStorage.getItem('passationOuverte') === '1'; } catch (e) {}
      this.html = `
        <div class="ss-passation ${ouverte ? '' : 'repliee'}">
          <div class="ss-passation-titre" onclick="NotesPassation.basculer()">
            <span class="ss-passation-fleche">${ouverte ? '▾' : '▸'}</span>
            📌 À savoir pour le prochain coaching${notes.length ? ` (${notes.length})` : ''}
          </div>
          ${notes.map(n => `
            <div class="ss-passation-note">
              <div><span class="ss-passation-qui">${date(n.created_at)} · ${escHtml(nom(n.coach_id))}</span> ${escHtml(n.texte)}</div>
              <button class="btn btn-secondary btn-small" onclick="NotesPassation.archiver('${n.id}')"
                >Supprimer cette note</button>
            </div>`).join('')}
          <div class="ss-passation-ajout">
            <input id="notesPassationTexte" class="form-input" maxlength="500"
              placeholder="Un fait marquant à noter pour le prochain coach (blessure, fatigue, événement…)"
              onkeydown="if (event.key === 'Enter') NotesPassation.ajouter()">
            <button class="btn btn-primary btn-small" onclick="NotesPassation.ajouter()">Ajouter</button>
          </div>
        </div>`;
      if (zone()) zone().innerHTML = this.html;
    } catch (e) {
      if (zone()) zone().innerHTML = '<div class="alert alert-error">Notes du prochain coaching : ' + escHtml(e.message) + '</div>';
    }
  },

  basculer() {
    const bloc = document.querySelector('#notesPassation .ss-passation');
    if (!bloc) return;
    const ouverte = bloc.classList.toggle('repliee') === false;
    bloc.querySelector('.ss-passation-fleche').textContent = ouverte ? '▾' : '▸';
    try { localStorage.setItem('passationOuverte', ouverte ? '1' : '0'); } catch (e) {}
    this.html = bloc.outerHTML;
  },

  async ajouter() {
    const champ = document.getElementById('notesPassationTexte');
    const texte = champ?.value.trim();
    if (!texte || !this.clientId) return;
    champ.disabled = true;
    try {
      await db.ajouterNotePassation(this.clientId, texte);
      await this.charger(this.clientId);
    } catch (e) {
      champ.disabled = false;
      toast('Erreur : ' + e.message, 'error');
    }
  },

  async archiver(id) {
    if (!confirm('Supprimer cette note ?')) return;
    try {
      await db.archiverNotePassation(id);
      await this.charger(this.clientId);
    } catch (e) { toast('Erreur : ' + e.message, 'error'); }
  },
};

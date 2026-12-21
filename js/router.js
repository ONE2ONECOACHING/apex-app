// APEX APP — Router SPA (hash-based)

// Mise à jour automatique : l'app ne recharge pas son code en changeant d'écran, donc
// un onglet ouvert avant une mise en ligne garde l'ancienne version. Toutes les 5 min
// (et au retour sur l'onglet), on relit index.html : si un fichier a changé de ?v=,
// la page se recharge au prochain changement d'écran (jamais pendant une saisie).
const MiseAJour = {
  disponible: false,
  _versions(doc) {
    return [...doc.querySelectorAll('script[src], link[rel="stylesheet"][href]')]
      .map(e => e.getAttribute('src') || e.getAttribute('href'))
      .filter(u => u.includes('?v=')).sort().join('|');
  },
  async verifier() {
    if (this.disponible) return;
    try {
      // Sans paramètre dans l'adresse : le service worker ne garde qu'une copie de la page
      const r = await fetch('./', { cache: 'no-store' });
      if (!r.ok) return;
      const enLigne = this._versions(new DOMParser().parseFromString(await r.text(), 'text/html'));
      if (enLigne && enLigne !== this._charge) this.disponible = true;
    } catch (_) { /* hors ligne : on réessaiera */ }
  },
  demarrer() {
    this._charge = this._versions(document);
    setInterval(() => this.verifier(), 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.verifier(); });
  },
};

const Router = {
  currentPage: null,
  userProfile: null,

  async init() {
    MiseAJour.demarrer();
    // Attacher le listener AVANT tout return anticipé : sinon après le flux
    // invite/recovery (set-password), les navigations suivantes restent bloquées. #45
    window.addEventListener('hashchange', () => this.route());
    // Retour / Suivant entre deux clients du même écran : l'adresse ne change pas
    window.addEventListener('popstate', () => {
      if (window.location.hash === this._hashAffiche) this.route();
    });
    // Detect Supabase password recovery redirect (retour Supabase avec access_token)
    // Ne pas confondre avec le lien d'invitation initial #invite?t=TOKEN&type=recovery
    if (window.location.hash.includes('access_token') && window.location.hash.includes('type=recovery')) {
      // Extraire les tokens AVANT de modifier le hash
      const hashStr = window.location.hash.substring(1);
      const hashParams = new URLSearchParams(hashStr);
      const at = hashParams.get('access_token');
      const rt = hashParams.get('refresh_token');
      // Établir la session explicitement (detectSessionInUrl est désactivé)
      if (at && rt) {
        try { await db.restoreSession(at, rt); } catch (_) {}
        // Backup dans sessionStorage au cas où
        sessionStorage.setItem('recovery_access_token', at);
        sessionStorage.setItem('recovery_refresh_token', rt);
      }
      history.replaceState(null, '', window.location.pathname + '#reset-password');
      document.getElementById('app').innerHTML = ResetPasswordPage.render();
      ResetPasswordPage.init();
      return;
    }
    // Detect Supabase invite redirect
    if (window.location.hash.includes('type=invite')) {
      // Établir la session AVANT de changer le hash (sinon les tokens sont perdus)
      await db.getSessionFromUrl();
      history.replaceState(null, '', window.location.pathname + '#set-password');
      document.getElementById('app').innerHTML = SetPasswordPage.render();
      SetPasswordPage.init();
      return;
    }
    await this.route();
  },

  async route() {
    // Extraire la route sans les query params du hash (ex: #invite?t=xxx → 'invite')
    const fullHash = window.location.hash.slice(1) || 'login';
    const hash = fullHash.split('?')[0];
    this._hashAffiche = window.location.hash;

    // Nouvelle version en ligne : recharger plutôt qu'afficher l'écran avec l'ancien code.
    // Petit délai : les enregistrements automatiques en attente (0,6 s) partent avant.
    if (MiseAJour.disponible && !['login', 'set-password', 'reset-password', 'invite'].includes(hash)) {
      setTimeout(() => window.location.reload(), 800);
      return;
    }

    // Retirer coach-wide seulement si on quitte les pages coach (évite le flash de layout)
    const coachHashes = ['coach-clients','coach-client-edit','coach-plan-edit','coach-journal','coach-journal-view','coach-habits-edit','coach-bilan-templates','coach-bilan-client','coach-mesure-client','coach-exercices','coach-prog-templates','coach-prog-template-edit','coach-client-programme','coach-training-client'];
    if (!coachHashes.includes(hash)) {
      document.body.classList.remove('coach-wide');
    }
    const user = await db.getUser();

    // Non connecté → login (sauf page invite qui est publique)
    if (!user && hash !== 'login' && hash !== 'invite') {
      window.location.hash = '#login';
      return;
    }

    // Page invite accessible sans connexion
    if (hash === 'invite') {
      document.getElementById('app').innerHTML = InvitePage.render();
      InvitePage.init();
      return;
    }

    // Connecté → charger profil
    if (user && !this.userProfile) {
      try {
        this.userProfile = await db.getProfile(user.id);
      } catch (e) {
        console.error('Profil non trouvé', e);
      }
    }

    // Connecté sur login → rediriger
    if (user && hash === 'login') {
      if (this.userProfile && this.userProfile.role === 'coach') {
        window.location.hash = '#coach-accueil';
      } else if (this.userProfile && !this.userProfile.onboarding_done) {
        window.location.hash = '#onboarding';
      } else {
        window.location.hash = '#dashboard';
      }
      return;
    }

    // Client sans onboarding → forcer changement de mdp d'abord, puis onboarding.
    // L'onboarding n'est accessible qu'une fois le mot de passe personnel choisi.
    const mdpPersonnel = !!user?.user_metadata?.mdp_personnel;
    if (user && this.userProfile && this.userProfile.role === 'client'
        && !this.userProfile.onboarding_done && hash !== 'set-password'
        && (hash !== 'onboarding' || !mdpPersonnel)) {
      window.location.hash = '#set-password';
      return;
    }
    // Nouveau coach (créé depuis l'écran Équipe) : choisir son mot de passe d'abord
    if (user && this.userProfile && this.userProfile.role === 'coach'
        && user.user_metadata?.mdp_a_choisir && !mdpPersonnel && hash !== 'set-password') {
      window.location.hash = '#set-password';
      return;
    }

    // Notifications : clients (après l'inscription) et coachs (messagerie)
    if (user && this.userProfile && (this.userProfile.role === 'coach' || this.userProfile.onboarding_done)) {
      PushNotifications.init(this.userProfile.id).catch(() => {});
    }

    // Cloisonnement role ↔ route
    const clientRoutes = ['dashboard', 'logbook', 'plan', 'snap', 'historique', 'recettes', 'client-bilan', 'onboarding', 'set-password', 'invite', 'mesure', 'entrainement', 'seance-active', 'tutorial', 'outils', 'menu', 'formation', 'messages'];
    const coachRoutes = ['coach-clients', 'coach-client-edit', 'coach-plan-edit', 'coach-journal', 'coach-journal-view', 'coach-habits-edit', 'coach-bilan-templates', 'coach-bilan-client', 'coach-mesure-client', 'coach-exercices', 'coach-prog-templates', 'coach-prog-template-edit', 'coach-client-programme', 'coach-training-client', 'coach-client-suivi', 'coach-formations', 'coach-equipe', 'coach-agenda', 'coach-seance-studio', 'coach-accueil', 'coach-calcul-nutrition', 'coach-journal-suivi', 'coach-messagerie', 'coach-client-messages', 'coach-programme-archive', 'coach-suivi', 'coach-cardio-modeles', 'coach-cardio-modele', 'coach-cardio-plan', 'coach-client-notifs', 'coach-client-facturation', 'coach-formules', 'coach-facturation', 'coach-gerants', 'coach-crm', 'coach-audit', 'coach-recettes', 'coach-recette-edit'];
    if (this.userProfile) {
      if (this.userProfile.role === 'coach' && clientRoutes.includes(hash) && hash !== 'set-password') {
        window.location.hash = '#coach-accueil';
        return;
      }
      if (this.userProfile.role === 'client' && coachRoutes.includes(hash)) {
        window.location.hash = '#dashboard';
        return;
      }
      // Client du studio sans suivi : app réduite (entraînement au studio, messages)
      if (this.userProfile.role === 'client' && this.userProfile.type_client === 'studio'
          && !['entrainement', 'messages', 'set-password'].includes(hash)) {
        window.location.hash = '#entrainement';
        return;
      }
    }

    // Une conversation ouverte se ferme quand on change de page
    if (typeof Chat !== 'undefined' && Chat.opts) Chat.fermer();

    // Menu de gauche de l'espace coach
    const ecranMenu = hash === 'coach-journal-suivi' && this.getParams().depuisSuivi ? 'coach-suivi' : hash;
    afficherMenuCoach(this.userProfile?.role === 'coach' && coachRoutes.includes(hash) ? ecranMenu : null);
    // Fiche client sur ordinateur : onglets des fiches ouvertes et colonne résumé
    if (typeof afficherFiche === 'function') afficherFiche(hash);
    // Écrans qui utilisent toute la largeur (les formulaires gardent une largeur limitée)
    document.body.classList.toggle('coach-plein', ['coach-agenda', 'coach-accueil', 'coach-messagerie',
      'coach-seance-studio', 'coach-journal-suivi', 'coach-clients', 'coach-suivi', 'coach-client-messages', 'coach-cardio-plan', 'coach-cardio-modele', 'coach-prog-template-edit', 'coach-gerants', 'coach-crm', 'coach-audit', 'coach-facturation', 'coach-recette-edit'].includes(hash));

    // Charger la page avec transition
    this.currentPage = hash;
    const app = document.getElementById('app');

    const loadPage = () => {
      switch (hash) {
        case 'login': app.innerHTML = LoginPage.render(); LoginPage.init(); break;
        case 'dashboard': app.innerHTML = DashboardPage.render(); DashboardPage.init(); break;
        case 'plan': app.innerHTML = PlanPage.render(); PlanPage.init(); break;
        case 'logbook': app.innerHTML = LogbookPage.render(); LogbookPage.init(); break;
        case 'snap': app.innerHTML = SnapPage.render(); SnapPage.init(); break;
        case 'historique': app.innerHTML = HistoriquePage.render(); HistoriquePage.init(); break;
        case 'recettes': app.innerHTML = RecettesPage.render(); RecettesPage.init(); break;
        case 'client-bilan': app.innerHTML = ClientBilanPage.render(); ClientBilanPage.init(); break;
        case 'onboarding': app.innerHTML = OnboardingPage.render(); OnboardingPage.init(); break;
        case 'set-password': app.innerHTML = SetPasswordPage.render(); SetPasswordPage.init(); break;
        case 'invite': app.innerHTML = InvitePage.render(); InvitePage.init(); break;
        case 'coach-clients': app.innerHTML = CoachClientsPage.render(); CoachClientsPage.init(); break;
        case 'coach-client-edit': app.innerHTML = CoachClientEditPage.render(); CoachClientEditPage.init(); break;
        case 'coach-client-notifs': app.innerHTML = CoachClientNotifsPage.render(); CoachClientNotifsPage.init(); break;
        case 'coach-plan-edit': app.innerHTML = CoachPlanEditPage.render(); CoachPlanEditPage.init(); break;
        case 'coach-journal':
        case 'coach-journal-view': app.innerHTML = CoachJournalPage.render(); CoachJournalPage.init(); break;
        case 'coach-habits-edit': app.innerHTML = CoachHabitsEditPage.render(); CoachHabitsEditPage.init(); break;
        case 'coach-bilan-templates': app.innerHTML = CoachBilanTemplatesPage.render(); CoachBilanTemplatesPage.init(); break;
        case 'coach-bilan-client': app.innerHTML = CoachBilanClientPage.render(); CoachBilanClientPage.init(); break;
        case 'mesure': app.innerHTML = MesurePage.render(); MesurePage.init(); break;
        case 'entrainement': app.innerHTML = EntrainementPage.render(); EntrainementPage.init(); break;
        case 'seance-active': app.innerHTML = SeanceActivePage.render(); SeanceActivePage.init(); break;
        case 'tutorial': app.innerHTML = TutorialPage.render(); TutorialPage.init(); break;
        case 'outils': app.innerHTML = OutilsPage.render(); OutilsPage.init(); break;
        case 'menu': app.innerHTML = MenuPage.render(); MenuPage.init(); break;
        case 'coach-mesure-client': app.innerHTML = CoachMesureClientPage.render(); CoachMesureClientPage.init(); break;
        case 'coach-exercices': app.innerHTML = CoachExercicesPage.render(); CoachExercicesPage.init(); break;
        case 'coach-recettes': app.innerHTML = CoachRecettesPage.render(); CoachRecettesPage.init(); break;
        case 'coach-recette-edit': app.innerHTML = CoachRecetteEditPage.render(); CoachRecetteEditPage.init(); break;
        case 'coach-prog-templates': app.innerHTML = CoachProgTemplatesPage.render(); CoachProgTemplatesPage.init(); break;
        case 'coach-prog-template-edit': app.innerHTML = CoachProgTemplateEditPage.render(); CoachProgTemplateEditPage.init(); break;
        case 'coach-client-programme': app.innerHTML = CoachClientProgrammePage.render(); CoachClientProgrammePage.init(); break;
        case 'coach-training-client': app.innerHTML = CoachTrainingClientPage.render(); CoachTrainingClientPage.init(); break;
        case 'coach-client-suivi':    app.innerHTML = CoachClientSuiviPage.render();   CoachClientSuiviPage.init();   break;
        case 'coach-formations':      app.innerHTML = CoachFormationsPage.render();    CoachFormationsPage.init();    break;
        case 'coach-equipe':          app.innerHTML = CoachEquipePage.render();        CoachEquipePage.init();        break;
        case 'coach-formules':        app.innerHTML = CoachFormulesPage.render();      CoachFormulesPage.init();      break;
        case 'coach-gerants':         app.innerHTML = CoachGerantsPage.render();       CoachGerantsPage.init();       break;
        case 'coach-crm':             app.innerHTML = CoachCrmPage.render();           CoachCrmPage.init();           break;
        case 'coach-audit':           app.innerHTML = CoachAuditPage.render();         CoachAuditPage.init();         break;
        case 'coach-facturation':     app.innerHTML = CoachFacturationPage.render();   CoachFacturationPage.init();   break;
        case 'coach-client-facturation': app.innerHTML = CoachClientFacturationPage.render(); CoachClientFacturationPage.init(); break;
        case 'coach-agenda':          app.innerHTML = CoachAgendaPage.render();        CoachAgendaPage.init();        break;
        case 'coach-seance-studio':   app.innerHTML = CoachSeanceStudioPage.render();  CoachSeanceStudioPage.init();  break;
        case 'coach-cardio-modeles':  app.innerHTML = CoachCardioModelesPage.render();  CoachCardioModelesPage.init();  break;
        case 'coach-cardio-modele':
        case 'coach-cardio-plan':     app.innerHTML = CoachCardioPlanPage.render();     CoachCardioPlanPage.init();     break;
        case 'coach-suivi':           app.innerHTML = CoachSuiviPage.render();         CoachSuiviPage.init();         break;
        case 'coach-programme-archive': app.innerHTML = CoachProgrammeArchivePage.render(); CoachProgrammeArchivePage.init(); break;
        case 'coach-accueil':         app.innerHTML = CoachAccueilPage.render();       CoachAccueilPage.init();       break;
        case 'coach-calcul-nutrition': app.innerHTML = CoachCalculNutritionPage.render(); CoachCalculNutritionPage.init(); break;
        case 'coach-journal-suivi':   app.innerHTML = CoachJournalSuiviPage.render();  CoachJournalSuiviPage.init();  break;
        case 'coach-messagerie':      app.innerHTML = CoachMessageriePage.render();    CoachMessageriePage.init();    break;
        case 'coach-client-messages': app.innerHTML = CoachClientMessagesPage.render(); CoachClientMessagesPage.init(); break;
        case 'messages':              app.innerHTML = ClientMessagesPage.render();     ClientMessagesPage.init();     break;
        case 'formation':             app.innerHTML = FormationPage.render();           FormationPage.init();           break;
        default: window.location.hash = '#login';
      }
      // Classe d'entrée sur le conteneur
      app.classList.remove('page-enter');
      void app.offsetWidth; // force reflow
      app.classList.add('page-enter');
    };

    // Si du contenu est déjà là, fade-out rapide avant de charger
    if (app.children.length > 0) {
      app.classList.add('page-exit');
      setTimeout(() => {
        app.classList.remove('page-exit');
        loadPage();
      }, 160);
    } else {
      loadPage();
    }

  },

  navigate(page, params) {
    if (params) sessionStorage.setItem('routeParams', JSON.stringify(params));
    // Même écran, autre client (onglets de fiches, « Suivant ») : l'adresse ne change
    // pas, donc pas d'évènement hashchange → nouvelle entrée d'historique et affichage
    if (window.location.hash.split('?')[0] === '#' + page) {
      try { history.pushState({ routeParams: params || null }, '', '#' + page); } catch (_) {}
      this.route();
      return;
    }
    window.location.hash = '#' + page;
    // Attacher les params à l'entrée d'historique courante : le bouton Retour
    // restaure alors le bon état (bon clientId) au lieu des derniers params écrits. #30
    if (params) { try { history.replaceState({ routeParams: params }, ''); } catch (_) {} }
  },

  getParams() {
    // Priorité à l'état d'historique (correct après Précédent/Suivant), repli sessionStorage
    if (history.state && history.state.routeParams) return history.state.routeParams;
    try { return JSON.parse(sessionStorage.getItem('routeParams') || '{}'); } catch { return {}; }
  },

  async logout() {
    // Fermer le modal de confirmation avant de naviguer
    const modal = document.getElementById('logoutModal');
    if (modal) modal.remove();
    await db.signOut();
    this.userProfile = null;
    // Recharger la page : rien de ce qui était en mémoire (résumés, compteurs, listes
    // lues avec les droits du compte précédent) ne passe au compte suivant
    window.location.replace(window.location.pathname + '#login');
    window.location.reload();
  },

  confirmLogout() {
    if (document.getElementById('logoutModal')) return;
    const modal = document.createElement('div');
    modal.id = 'logoutModal';
    modal.innerHTML = `
      <div style="position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:1.5rem;">
        <div style="background:var(--white);border-radius:var(--radius);padding:1.75rem 1.5rem;width:100%;max-width:320px;text-align:center;box-shadow:0 8px 40px rgba(0,0,0,0.2);">
          <div style="font-size:2rem;margin-bottom:0.75rem;">⏻</div>
          <div style="font-weight:700;font-size:16px;margin-bottom:0.5rem;">Se déconnecter ?</div>
          <div style="font-size:13px;color:var(--gray-light);margin-bottom:1.5rem;line-height:1.5;">Tu devras te reconnecter pour accéder à ton espace.</div>
          <div style="display:flex;gap:10px;">
            <button class="btn btn-secondary" style="flex:1;" onclick="document.getElementById('logoutModal').remove()">Annuler</button>
            <button class="btn" style="flex:1;background:#E05252;color:white;border-color:#E05252;" onclick="Router.logout()">Déconnexion</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }
};

// Helpers
function formatDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Bulle d'information immédiate sur tout élément [data-info] (survol, ou toucher sur téléphone) :
// l'attribut title met trop de temps à s'afficher dans Safari et jamais au doigt.
(function () {
  let bulle = null;
  const cacher = () => { if (bulle) { bulle.remove(); bulle = null; } };
  const montrer = el => {
    cacher();
    bulle = document.createElement('div');
    bulle.className = 'info-bulle';
    bulle.textContent = el.dataset.info;
    document.body.appendChild(bulle);
    const r = el.getBoundingClientRect(), b = bulle.getBoundingClientRect();
    bulle.style.left = Math.max(8, Math.min(r.left + r.width / 2 - b.width / 2, window.innerWidth - b.width - 8)) + 'px';
    bulle.style.top = (r.top - b.height - 6 < 8 ? r.bottom + 6 : r.top - b.height - 6) + 'px';
  };
  document.addEventListener('mouseover', e => { const el = e.target.closest?.('[data-info]'); if (el) montrer(el); });
  document.addEventListener('mouseout', e => { if (e.target.closest?.('[data-info]')) cacher(); });
  document.addEventListener('click', e => { const el = e.target.closest?.('[data-info]'); if (el) montrer(el); else cacher(); });
  document.addEventListener('scroll', cacher, true);
})();

function todayStr() {
  return formatDate(new Date());
}

function formatDateFR(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

function creneauLabel(code) {
  const labels = {
    'petit_dejeuner': 'Petit-déjeuner', 'petit_dejeuner_sale': 'Petit-déjeuner salé',
    'petit_dejeuner_sucre': 'Petit-déjeuner sucré', 'collation_matin': 'Collation matin',
    'dejeuner': 'Déjeuner', 'collation_apres_midi': 'Collation après-midi',
    'diner': 'Dîner', 'collation_soir': 'Collation soir'
  };
  return labels[code] || code;
}

function creneauIcon(code) {
  const icons = {
    'petit_dejeuner': '🌅', 'petit_dejeuner_sale': '🥓', 'petit_dejeuner_sucre': '🥐',
    'collation_matin': '🍎', 'dejeuner': '🍽️',
    'collation_apres_midi': '🥜', 'diner': '🌙', 'collation_soir': '🫖'
  };
  return icons[code] || '🍴';
}

function pctBar(current, target, color) {
  const pct = target > 0 ? Math.min(100, Math.round(current / target * 100)) : 0;
  const over = current > target;
  const style = color ? `width:${pct}%;background:${color}` : `width:${pct}%`;
  return `<div class="pct-bar"><div class="pct-fill ${over ? 'over' : ''}" style="${style}"></div></div>`;
}

function noteEmoji(note) {
  if (note >= 8) return '🟢';
  if (note >= 5) return '🟡';
  return '🔴';
}

// ── Navigation partagée — pages client ───────────────────────
function clientNav(activeTab) {
  const items = Router.userProfile?.type_client === 'studio' ? [
    { key: 'entrainement', icon: '💪', label: 'Entraînement' },
    { key: 'messages',     icon: '💬', label: 'Messages' },
  ] : [
    { key: 'dashboard',    icon: '🏠', label: 'Accueil' },
    { key: 'logbook',      icon: '🥗', label: 'Nutrition' },
    { key: 'entrainement', icon: '💪', label: 'Entraîn.' },
    { key: 'formation',    icon: '📚', label: 'Formation' },
    { key: 'mesure',       icon: '📏', label: 'Mesures' },
    { key: 'outils',       icon: '🛠️', label: 'Outils' },
  ];
  return `<nav class="nav-bottom"><div class="nav-inner">${items.map(i =>
    `<a class="nav-item${i.key === activeTab ? ' active' : ''}" href="#${i.key}"><span class="nav-icon">${i.icon}</span><span class="nav-label">${i.label}</span></a>`
  ).join('')}</div></nav>`;
}

// ── Navigation partagée — pages client coach ─────────────────
// ── Menu de gauche de l'espace coach ───────────────────────────────────────
// Chaque entrée regroupe les écrans qui lui appartiennent (pour la surbrillance).
const MENU_COACH = [
  { route: 'coach-accueil',         icone: '🏠', label: 'Tableau de bord', ecrans: ['coach-accueil'] },
  { route: 'coach-agenda',          icone: '📅', label: 'Agenda',          ecrans: ['coach-agenda'] },
  { route: 'coach-clients',         icone: '👥', label: 'Clients',         ecrans: ['coach-clients', 'coach-client-edit', 'coach-plan-edit', 'coach-journal',
      'coach-journal-view', 'coach-habits-edit', 'coach-bilan-client', 'coach-mesure-client', 'coach-client-programme',
      'coach-training-client', 'coach-client-suivi', 'coach-seance-studio', 'coach-calcul-nutrition', 'coach-journal-suivi', 'coach-client-messages', 'coach-programme-archive', 'coach-cardio-plan', 'coach-client-notifs', 'coach-client-facturation'] },
  { route: 'coach-suivi',           icone: '📋', label: 'Suivi',           ecrans: ['coach-suivi'], compteurSuivi: true },
  { route: 'coach-messagerie',      icone: '💬', label: 'Messagerie',      ecrans: ['coach-messagerie'], compteur: true },
  { route: 'coach-prog-templates',  icone: '📚', label: 'Bibliothèque',    ecrans: ['coach-prog-templates', 'coach-prog-template-edit',
      'coach-exercices', 'coach-bilan-templates', 'coach-formations', 'coach-cardio-modeles', 'coach-cardio-modele', 'coach-recettes', 'coach-recette-edit'] },
  { route: 'coach-gerants',         icone: '📊', label: 'Chiffres du studio', ecrans: ['coach-gerants'], gerant: true },
  { route: 'coach-crm',             icone: '🎯', label: 'Leads',           ecrans: ['coach-crm', 'coach-audit'], gerant: true, compteurLeads: true },
  { route: 'coach-equipe',          icone: '🧑‍🤝‍🧑', label: 'Équipe',     ecrans: ['coach-equipe'], gerant: true },
  { route: 'coach-facturation',     icone: '💶', label: 'Facturation',     ecrans: ['coach-facturation'], gerant: true },
  { route: 'coach-formules',        icone: '🏷️', label: 'Formules',        ecrans: ['coach-formules'], gerant: true },
];

function afficherMenuCoach(hash) {
  let nav = document.getElementById('coachMenu');
  if (!hash) {
    document.body.classList.remove('coach-layout');
    if (nav) nav.remove();
    return;
  }
  const me = Router.userProfile || {};
  if (!nav) {
    nav = document.createElement('nav');
    nav.id = 'coachMenu';
    nav.className = 'coach-menu';
    document.body.insertBefore(nav, document.getElementById('app'));
  }
  document.body.classList.add('coach-layout');
  const lien = m => `<a href="#${m.route}" class="coach-menu-item ${m.ecrans.includes(hash) ? 'on' : ''}">
      <span class="coach-menu-icone">${m.icone}</span>${m.label}${m.compteur ? '<span class="coach-menu-badge" data-compteur-messages hidden></span>' : ''}${m.compteurSuivi ? '<span class="coach-menu-badge" data-compteur-suivi hidden></span>' : ''}${m.compteurLeads ? '<span class="coach-menu-badge" data-compteur-leads hidden></span>' : ''}</a>`;
  const coachs = MENU_COACH.filter(m => !m.gerant);
  const gerants = MENU_COACH.filter(m => m.gerant && me.is_gerant);
  nav.innerHTML = `
    <div class="coach-menu-logo">ONE2ONE</div>
    ${coachs.map(lien).join('')}
    ${gerants.length ? `<div class="coach-menu-section">Gérants</div>${gerants.map(lien).join('')}` : ''}
    <div class="coach-menu-pied">
      <div class="coach-menu-moi">${escHtml(`${me.prenom || ''} ${me.nom || ''}`.trim())}${me.is_gerant ? '<span>gérant</span>' : ''}</div>
      <button class="coach-menu-item" onclick="Router.confirmLogout()"><span class="coach-menu-icone">⏻</span>Déconnexion</button>
    </div>`;
  if (typeof rafraichirCompteurMessages === 'function') rafraichirCompteurMessages();
  if (typeof rafraichirCompteurSuivi === 'function') rafraichirCompteurSuivi();
  if (typeof rafraichirCompteurLeads === 'function') rafraichirCompteurLeads();
}

// Onglets de la bibliothèque (programmes, exercices, modèles de bilans, formations)
function biblioNav(actif) {
  const onglets = [
    ['coach-prog-templates', 'Programmes'],
    ['coach-cardio-modeles', 'Plans cardio'],
    ['coach-exercices', 'Exercices'],
    ['coach-recettes', 'Recettes'],
    ['coach-bilan-templates', 'Modèles de bilans'],
    ['coach-formations', 'Formations'],
  ];
  return `<div class="tabs" style="margin-bottom:1.25rem;">${onglets.map(([k, l]) =>
    `<button class="tab${k === actif ? ' active' : ''}" onclick="window.location.hash='#${k}'">${l}</button>`).join('')}</div>`;
}

// Onglets de la fiche client, regroupés comme dans le cahier des charges.
// Chaque onglet n'apparaît que si le coach y a droit (Suivi : référent ou
// gérant) et selon le type de client (studio sans suivi : ni plan ni suivi).
const FICHE_ONGLETS = [
  { cle: 'infos',        label: 'Infos',              pages: [['coach-client-edit', 'Infos']] },
  { cle: 'entrainement', label: 'Entraînement',       pages: [['coach-client-programme', 'Programmes'], ['coach-training-client', 'Séances faites']] },
  { cle: 'plan',         label: 'Plan alimentaire',   pages: [['coach-plan-edit', 'Plan'], ['coach-calcul-nutrition', 'Calcul (TDEE)'], ['coach-habits-edit', 'Habitudes']] },
  { cle: 'suivi',        label: 'Suivi',              pages: [['coach-journal-suivi', 'Journal de suivi'], ['coach-journal', 'Journal'], ['coach-bilan-client', 'Bilans'], ['coach-mesure-client', 'Mesures']] },
  { cle: 'messages',     label: 'Messages',           pages: [['coach-client-messages', 'Messages']] },
  { cle: 'notifs',       label: 'Notifications',      pages: [['coach-client-notifs', 'Notifications']] },
  { cle: 'factu',        label: 'Facturation',        pages: [['coach-client-facturation', 'Facturation']] },
];
const _ficheClients = new Map();   // profils déjà chargés, pour les droits
let _ficheCoachs = null;           // comptes coach, pour afficher le référent

function coachClientNav(clientId, activeTab) {
  const page = { 'coach-seance-studio': 'coach-client-programme', 'coach-programme-archive': 'coach-client-programme', 'coach-cardio-plan': 'coach-client-programme', 'coach-journal-view': 'coach-journal',
                 'coach-client-suivi': 'coach-journal' }[activeTab] || activeTab;
  const groupe = FICHE_ONGLETS.find(g => g.pages.some(([k]) => k === page)) || FICHE_ONGLETS[0];
  const navId = 'ficheNav' + Math.random().toString(36).slice(2, 8);
  setTimeout(() => ajusterFicheNav(navId, clientId), 0);
  const btn = (k, label, actif, attrs = '') => `<button class="fm-item${actif ? ' on' : ''}" ${attrs}
      onclick="Router.navigate('${k}',{clientId:'${clientId}'})">${label}</button>`;
  return `
    <div id="${navId}" style="margin-bottom:1.25rem;">
      <div class="fiche-entete" data-entete></div>
      <div class="fiche-menu">${FICHE_ONGLETS.filter(g => g.cle !== 'factu' || Router.userProfile?.is_gerant).map(g => btn(g.pages[0][0], g.label, g === groupe, `data-groupe="${g.cle}"`)).join('')}</div>
      ${groupe.pages.length > 1 ? `<div class="fiche-sous-onglets">${
        groupe.pages.map(([k, label]) => `<button class="${k === page ? 'on' : ''}"
          onclick="Router.navigate('${k}',{clientId:'${clientId}'})">${label}</button>`).join('')}</div>` : ''}
    </div>`;
}

async function ajusterFicheNav(navId, clientId) {
  try {
    let client = _ficheClients.get(clientId);
    if (!client) { client = await db.getProfile(clientId); _ficheClients.set(clientId, client); }
    const me = Router.userProfile;
    const studio = client.type_client === 'studio';
    const suivi = !studio && (me?.is_gerant || client.coach_referent_id === me?.id);
    const nav = document.getElementById(navId);
    if (!nav) return;
    nav.querySelector('[data-groupe="plan"]')?.classList.toggle('hidden', studio);
    nav.querySelector('[data-groupe="notifs"]')?.classList.toggle('hidden', studio);
    nav.querySelector('[data-groupe="factu"]')?.classList.toggle('hidden', !me?.is_gerant);
    nav.querySelector('[data-groupe="suivi"]')?.classList.toggle('hidden', !suivi);
    // Messages : conversation de suivi (référent, gérants) ou Équipe ONE2ONE (tous les
    // coachs) ; seul un client à distance n'a pas de conversation Équipe
    nav.querySelector('[data-groupe="messages"]')?.classList.toggle('hidden',
      client.type_client === 'distance' && !(me?.is_gerant || client.coach_referent_id === me?.id));

    const entete = nav.querySelector('[data-entete]');
    if (entete) {
      const types = { suivi: 'Studio + suivi', distance: 'Suivi à distance', studio: 'Studio sans suivi' };
      if (!_ficheCoachs) _ficheCoachs = await db.getCoachs().catch(() => []);
      const ref = _ficheCoachs.find(c => c.id === client.coach_referent_id);
      entete.innerHTML = `
        <div class="fiche-nom">${escHtml(`${client.prenom || ''} ${client.nom || ''}`.trim())}</div>
        <div class="fiche-infos">
          <span class="fiche-pastille">${types[client.type_client] || 'Client'}</span>
          ${ref ? `<span>Référent : ${escHtml(`${ref.prenom || ''} ${ref.nom || ''}`.trim())}</span>` : ''}
        </div>`;
    }
  } catch (_) { /* en cas d'erreur, tous les onglets restent affichés ; la base applique les droits */ }
}

function clientCurrentWeek(client) {
  if (client.date_debut) {
    const start = new Date(client.date_debut + 'T00:00:00');
    const diff = Math.floor((new Date() - start) / (7 * 24 * 3600 * 1000));
    return Math.max(1, diff + 1);
  }
  return client.semaine_courante || 1;
}

function lastSaturdayStr(date) {
  const d = new Date(date || new Date());
  const back = (d.getDay() + 1) % 7; // sam=0, dim=1, lun=2 …
  d.setDate(d.getDate() - back);
  return formatDate(d);
}

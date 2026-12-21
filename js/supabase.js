// APEX APP — Supabase Client & Auth
let _supabase = null;

function getSupabase() {
  if (!_supabase) {
    _supabase = supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON_KEY, {
      auth: { detectSessionInUrl: false } // On gère la session manuellement depuis le hash
    });
  }
  return _supabase;
}

const db = {
  // Auth
  async signIn(email, password) {
    const { data, error } = await getSupabase().auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  },

  async signOut() {
    // Cet appareil ne reçoit plus les notifications du compte qui se déconnecte
    // (tablette partagée du studio, ordinateur commun)
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) await getSupabase().from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    } catch (_) {}
    await getSupabase().auth.signOut();
  },

  async resetPassword(email) {
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin
    });
    if (error) throw error;
  },

  async updatePassword(newPassword) {
    // mdp_personnel : le client a choisi son propre mot de passe (lu par le routeur)
    const { error } = await getSupabase().auth.updateUser({
      password: newPassword,
      data: { mdp_personnel: true }
    });
    if (error) throw error;
  },

  async verifyInviteToken(email, token) {
    // Vérifie l'OTP recovery directement — établit la session sans redirect
    const { data, error } = await getSupabase().auth.verifyOtp({
      email,
      token,
      type: 'recovery',
    });
    if (error) throw error;
    return data.session;
  },

  async restoreSession(accessToken, refreshToken) {
    const { error } = await getSupabase().auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    if (error) throw error;
  },

  async getSessionFromUrl() {
    // Extraire access_token + refresh_token du hash URL
    // ex: #access_token=xxx&refresh_token=yyy&type=recovery
    const hashStr = window.location.hash.substring(1);
    const params = new URLSearchParams(hashStr);
    const accessToken = params.get('access_token');
    const refreshToken = params.get('refresh_token');

    if (accessToken && refreshToken) {
      // Établir explicitement la session depuis les tokens
      const { data, error } = await getSupabase().auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (error) throw error;
      return data.session;
    }

    // Fallback : session déjà en mémoire
    const { data } = await getSupabase().auth.getSession();
    return data.session;
  },

  async getUser() {
    const { data: { user } } = await getSupabase().auth.getUser();
    return user;
  },

  async getProfile(userId) {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (error) throw error;
    return data;
  },

  // Plans nutritionnels
  async getActivePlan(profileId) {
    const { data, error } = await getSupabase()
      .from('plans_nutritionnels')
      .select('*')
      .eq('profile_id', profileId)
      .eq('actif', true)
      .order('semaine', { ascending: false })
      .limit(1)
      .single();
    if (error && error.code !== 'PGRST116') throw error;
    return data;
  },

  async getPlanRepas(planId) {
    const { data, error } = await getSupabase()
      .from('plan_repas')
      .select('*')
      .eq('plan_id', planId)
      .order('position');
    if (error) throw error;
    return data;
  },

  // Journal
  async getJournalEntries(profileId, date) {
    const { data, error } = await getSupabase()
      .from('journal_entries')
      .select('*')
      .eq('profile_id', profileId)
      .eq('date_entree', date)
      .order('created_at');
    if (error) throw error;
    return data;
  },

  async addJournalEntry(entry) {
    const { data, error } = await getSupabase()
      .from('journal_entries')
      .insert(entry)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteJournalEntry(id) {
    const { error } = await getSupabase()
      .from('journal_entries')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  async getJournalRange(profileId, dateFrom, dateTo) {
    const { data, error } = await getSupabase()
      .from('journal_entries')
      .select('*')
      .eq('profile_id', profileId)
      .gte('date_entree', dateFrom)
      .lte('date_entree', dateTo)
      .order('date_entree', { ascending: false });
    if (error) throw error;
    return data;
  },

  // Coach — Clients
  // Clients suivis, au studio ou à distance (pas les clients du studio sans suivi)
  async getAllClients() {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('*')
      .eq('role', 'client')
      .in('type_client', ['suivi', 'distance'])
      .neq('actif', false)
      .order('prenom');
    if (error) throw error;
    return data;
  },

  // Tous les clients, pour l'agenda (les clients à distance n'y sont pas proposés)
  async getClientsAgenda() {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('id, prenom, nom, type_client, facturation_mixte, telephone, coach_referent_id')
      .eq('role', 'client')
      .neq('actif', false)
      .order('prenom');
    if (error) throw error;
    return data || [];
  },

  // Client du studio sans accès app (compte bloqué, via edge function)
  async createStudioClient({ prenom, nom, telephone, email }) {
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) throw new Error('Non connecté');

    const res = await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/invite-client`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ studio: true, prenom, nom, telephone, email }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) throw new Error(json.error || json.message || `Erreur serveur (${res.status})`);
    return json; // { profileId }
  },

  // ── CRM : leads (gérants seulement : la base refuse les autres) ──────────

  async getLeads() {
    const lignes = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await getSupabase().from('leads').select('*')
        .order('cree_le', { ascending: false }).range(de, de + 999);
      if (error) throw error;
      lignes.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return lignes;
  },

  async creerLead(champs) {
    const { data, error } = await getSupabase().from('leads').insert(champs).select().single();
    if (error) throw error;
    return data;
  },

  // ── Audits du bilan (gérants ; référent une fois client) ─────────────────
  async getAuditsLeads() {
    const { data, error } = await getSupabase().from('audits')
      .select('id, lead_id, jeton, statut, rempli_le, genere_le, cree_le, erreur')
      .order('cree_le', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async getAudit(id) {
    const { data, error } = await getSupabase().from('audits').select('*').eq('id', id).single();
    if (error) throw error;
    return data;
  },

  async creerLienAudit(leadId) {
    const { data, error } = await getSupabase().from('audits').insert({ lead_id: leadId })
      .select('id, lead_id, jeton, statut, rempli_le, genere_le, cree_le, erreur').single();
    if (error) throw error;
    return data;
  },

  async regenererAudit(auditId) {
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) throw new Error('Non connecté');
    const res = await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/audit-bilan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ action: 'regenerer', audit_id: auditId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) throw new Error(json?.erreur || `Erreur serveur (${res.status})`);
    return json;
  },

  async majLead(id, patch) {
    const { data, error } = await getSupabase().from('leads').update(patch).eq('id', id).select().single();
    if (error) throw error;
    return data;
  },

  // Leads à traiter aujourd'hui pour un gérant (tableau de bord) : ses leads en
  // cours dont la relance, le rappel ou le RDV tombe aujourd'hui ou avant, et
  // les nouveaux leads que personne n'a encore pris
  async getLeadsDuJour(gerantId) {
    const fin = new Date(); fin.setHours(23, 59, 59, 999);
    const { data, error } = await getSupabase().from('leads')
      .select('id, prenom, nom, telephone, etape, relances, prochaine_le, rappel_le, rdv_le, rdv_rappele_le, responsable_id, cree_le')
      .in('etape', ['a_contacter', 'setting', 'rdv'])
      .or(`responsable_id.eq.${gerantId},responsable_id.is.null`);
    if (error) throw error;
    return (data || []).filter(l => !l.responsable_id || CRM.echeance(l) && new Date(CRM.echeance(l)) <= fin);
  },

  // ── Facturation (gérants seulement : la base refuse les autres) ──────────

  async getFormules() {
    const { data, error } = await getSupabase()
      .from('formules').select('*').order('actif', { ascending: false }).order('nom');
    if (error) throw error;
    return data || [];
  },

  // Création (sans id) ou modification d'une formule du catalogue
  async saveFormule(f) {
    const sb = getSupabase();
    const champs = { nom: f.nom, prix_mensuel: f.prix_mensuel, duree_mois: f.duree_mois ?? null, actif: f.actif ?? true };
    const req = f.id ? sb.from('formules').update(champs).eq('id', f.id) : sb.from('formules').insert(champs);
    const { data, error } = await req.select().single();
    if (error) throw error;
    return data;
  },

  // Facturation d'un client, avec ses abonnements en plus (abonnements_suppl)
  async getFacturationClient(clientId) {
    const sb = getSupabase();
    const [{ data, error }, { data: suppl, error: e2 }] = await Promise.all([
      sb.from('facturation_clients').select('*').eq('client_id', clientId).maybeSingle(),
      sb.from('facturation_abonnements').select('*').eq('client_id', clientId).order('cree_le'),
    ]);
    if (error) throw error;
    if (e2) throw e2;
    return data || suppl?.length ? { ...(data || {}), abonnements_suppl: suppl || [] } : null;
  },

  // Abonnements en plus d'un client : la liste remplace l'ancienne (lignes retirées supprimées)
  async saveAbonnementsSuppl(clientId, liste) {
    const sb = getSupabase();
    const { data: avant, error } = await sb.from('facturation_abonnements').select('id').eq('client_id', clientId);
    if (error) throw error;
    const garder = new Set(liste.filter(a => a.id).map(a => a.id));
    const retires = (avant || []).map(a => a.id).filter(id => !garder.has(id));
    for (const a of liste) {
      const champs = { client_id: clientId, formule_id: a.formule_id || null, montant: a.montant, debut: a.debut || null, fin_engagement: a.fin_engagement || null };
      const { error: e } = a.id
        ? await sb.from('facturation_abonnements').update(champs).eq('id', a.id)
        : await sb.from('facturation_abonnements').insert(champs);
      if (e) throw e;
    }
    if (retires.length) {
      const { error: e } = await sb.from('facturation_abonnements').delete().in('id', retires);
      if (e) throw e;
    }
    const { data, error: e3 } = await sb.from('facturation_abonnements').select('*').eq('client_id', clientId).order('cree_le');
    if (e3) throw e3;
    return data || [];
  },

  async saveFacturationClient(clientId, champs) {
    const { data, error } = await getSupabase()
      .from('facturation_clients').upsert({ client_id: clientId, ...champs }, { onConflict: 'client_id' })
      .select().single();
    if (error) throw error;
    return data;
  },

  // Facturation de tous les clients, chacune avec ses abonnements en plus (abonnements_suppl)
  async getFacturationsClients() {
    const sb = getSupabase();
    const [{ data, error }, { data: suppl, error: e2 }] = await Promise.all([
      sb.from('facturation_clients').select('*'),
      sb.from('facturation_abonnements').select('*').order('cree_le'),
    ]);
    if (error) throw error;
    if (e2) throw e2;
    const parClient = new Map();
    (suppl || []).forEach(a => parClient.set(a.client_id, [...(parClient.get(a.client_id) || []), a]));
    const liste = (data || []).map(f => ({ ...f, abonnements_suppl: parClient.get(f.client_id) || [] }));
    for (const [client_id, abonnements_suppl] of parClient)
      if (!liste.some(f => f.client_id === client_id)) liste.push({ client_id, abonnements_suppl });
    return liste;
  },

  // Lecture du compte Stripe (Edge Function stripe-gerant, gérants seulement)
  async stripe(action, extra = {}) {
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) throw new Error('Non connecté');
    const res = await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/stripe-gerant`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ action, ...extra }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.error) throw new Error(json?.error || json?.message || `Erreur serveur (${res.status})`);
    return json;
  },

  // Prélèvements Stripe d'un mois (« AAAA-MM-01 »), le plus récent d'abord
  async getPrelevements(mois) {
    const { data, error } = await getSupabase()
      .from('prelevements').select('*').eq('mois', mois).order('cree_le', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  // Relie (ou délie, cus = null) un client de l'app à son client Stripe
  // Autres clients de l'app reliés au même client Stripe (couple, duo : une seule carte)
  async autresRelies(cus, clientId) {
    const sb = getSupabase();
    const { data, error } = await sb.from('facturation_clients').select('client_id')
      .eq('stripe_customer_id', cus).neq('client_id', clientId);
    if (error) throw error;
    if (!data?.length) return [];
    const { data: profils, error: e2 } = await sb.from('profiles').select('id, prenom, nom').in('id', data.map(x => x.client_id));
    if (e2) throw e2;
    return profils || [];
  },

  async relierStripe(clientId, cus) {
    const { data, error } = await getSupabase()
      .from('facturation_clients').upsert({ client_id: clientId, stripe_customer_id: cus }, { onConflict: 'client_id' })
      .select().single();
    if (error) {
      if (error.code === '23505') throw new Error('ce client Stripe est déjà relié à un autre client de l\'app');
      throw error;
    }
    return data;
  },

  // Clients pour le tableau de bord gérants (arrivées, départs, référents)
  async getClientsTableau() {
    const { data, error } = await getSupabase()
      .from('profiles').select('id, prenom, nom, email, type_client, mode_facturation, actif, created_at, inactif_depuis, coach_referent_id')
      .eq('role', 'client');
    if (error) throw error;
    return data || [];
  },

  // Tous les clients (actifs ou non, tous types), pour la facturation du mois
  async getClientsFacturation() {
    const { data, error } = await getSupabase()
      .from('profiles').select('id, prenom, nom, email, type_client, mode_facturation, actif')
      .eq('role', 'client').order('prenom');
    if (error) throw error;
    return data || [];
  },

  // Coachings qui commencent dans [debut, fin[, par paquets de 1 000
  async getCoachingsPeriode(debut, fin) {
    const lignes = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await getSupabase()
        .from('agenda_creneaux').select('id, client_id, coach_id, debut, fin, en_plus')
        .eq('type', 'coaching').gte('debut', debut).lt('debut', fin)
        .order('debut').range(de, de + 999);
      if (error) throw error;
      lignes.push(...(data || []));
      if (!data || data.length < 1000) return lignes;
    }
  },

  // Créneaux supprimés dont la séance tombait dans [debut, fin[
  async getSuppressionsPeriode(debut, fin) {
    const { data, error } = await getSupabase()
      .from('agenda_suppressions').select('*')
      .eq('type', 'coaching').gte('debut', debut).lt('debut', fin).order('debut');
    if (error) throw error;
    return data || [];
  },

  // ── Agenda ────────────────────────────────────────────────────────────────

  // Créneaux qui chevauchent la période [debut, fin[ (dates ISO)
  async getCreneaux(debut, fin) {
    const { data, error } = await getSupabase()
      .from('agenda_creneaux')
      .select('*')
      .lt('debut', fin)
      .gt('fin', debut)
      .order('debut');
    if (error) throw error;
    return data || [];
  },

  async insertCreneaux(rows) {
    const { data, error } = await getSupabase()
      .from('agenda_creneaux')
      .insert(rows)
      .select();
    if (error) throw error;
    return data || [];
  },

  async updateCreneau(id, patch) {
    const { error } = await getSupabase()
      .from('agenda_creneaux')
      .update(patch)
      .eq('id', id);
    if (error) throw error;
  },

  async deleteCreneau(id) {
    const { error } = await getSupabase()
      .from('agenda_creneaux')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  // Supprime le créneau et les suivants d'une même récurrence
  // Séries sans fin (agenda_series) : création, arrêt, prolongation à 6 mois
  async creerSerie(id, intervalle) {
    const { error } = await getSupabase().from('agenda_series').insert({ id, intervalle });
    if (error) throw error;
  },

  async arreterSerie(id) {
    const { error } = await getSupabase().from('agenda_series').update({ active: false }).eq('id', id);
    if (error) throw error;
  },

  async getSeriesActives() {
    const { data, error } = await getSupabase().from('agenda_series').select('id').eq('active', true);
    if (error) throw error;
    return (data || []).map(s => s.id);
  },

  async prolongerSeries() {
    const { data, error } = await getSupabase().rpc('prolonger_series');
    if (error) throw error;
    return data || 0;
  },

  async deleteSerieDepuis(serieId, debut) {
    const { error } = await getSupabase()
      .from('agenda_creneaux')
      .delete()
      .eq('serie_id', serieId)
      .gte('debut', debut);
    if (error) throw error;
  },

  // ── Messagerie ───────────────────────────────────────────────────────────
  // canal « suivi » : client suivi ↔ référent ; « equipe » : client studio ↔ équipe

  async getMessages(clientId, canal, limite = 200) {
    const { data, error } = await getSupabase()
      .from('messages')
      .select('*')
      .eq('client_id', clientId)
      .eq('canal', canal)
      .order('cree_le', { ascending: false })
      .limit(limite);
    if (error) throw error;
    return (data || []).reverse();
  },

  async envoyerMessage(clientId, canal, champs) {
    const { data, error } = await getSupabase()
      .from('messages')
      .insert({ client_id: clientId, canal, auteur_id: Router.userProfile.id, ...champs })
      .select()
      .single();
    if (error) throw error;
    // Notification au(x) destinataire(s), sans bloquer l'envoi
    this._notifierMessage(data.id).catch(() => {});
    return data;
  },

  async _notifierMessage(messageId) {
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) return;
    await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/message-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ messageId }),
    });
  },

  async supprimerMessage(id) {
    const { error } = await getSupabase().from('messages').update({ supprime: true }).eq('id', id);
    if (error) throw error;
  },

  // L'heure de lecture est celle du serveur (fiable pour le « Vu »)
  async marquerConversationLue(clientId, canal) {
    const { error } = await getSupabase().rpc('marquer_conversation_lue', { p_client: clientId, p_canal: canal });
    if (error) throw error;
  },

  async getLecturesConversation(clientId, canal) {
    const { data, error } = await getSupabase().from('messages_lectures')
      .select('lecteur_id, lu_jusqu_a').eq('client_id', clientId).eq('canal', canal);
    if (error) throw error;
    return data || [];
  },

  // Photo ou vocal : envoyé dans le stockage privé « messages »
  async envoyerPieceMessage(clientId, canal, fichier, extension) {
    const path = `${clientId}/${canal}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
    const { error } = await getSupabase().storage.from('messages').upload(path, fichier, { upsert: false, contentType: fichier.type || undefined });
    if (error) throw error;
    return path;
  },

  async urlPieceMessage(path) {
    const { data, error } = await getSupabase().storage.from('messages').createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  },

  // Dernière activité et non-lus de chaque conversation visible
  async getConversationsResume() {
    const { data, error } = await getSupabase().rpc('conversations_resume');
    if (error) throw error;
    return data || [];
  },

  // Client studio : ouvrir l'accès à l'app (mot de passe aléatoire)
  async ouvrirAccesClientStudio(clientId, email) {
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) throw new Error('Non connecté');
    const res = await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/invite-client`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ action: 'ouvrir_acces', clientId, email }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) throw new Error(json.error || json.message || `Erreur serveur (${res.status})`);
    return json; // { email, password }
  },

  // ── Journal de suivi (référent : lecture et écriture ; gérants : lecture) ─

  async getJournalSuivi(clientId) {
    const sb = getSupabase();
    const [{ data: lignes, error: e1 }, { data: entete, error: e2 }] = await Promise.all([
      sb.from('journal_suivi').select('*').eq('client_id', clientId).order('semaine'),
      sb.from('journal_suivi_entete').select('*').eq('client_id', clientId).maybeSingle(),
    ]);
    if (e1) throw e1;
    if (e2) throw e2;
    return { lignes: lignes || [], entete };
  },

  async saveJournalLigne(clientId, semaine, champs) {
    const { data, error } = await getSupabase().from('journal_suivi')
      .upsert({ client_id: clientId, semaine, ...champs,
                maj_par: Router.userProfile?.id || null, maj_le: new Date().toISOString() },
              { onConflict: 'client_id,semaine' })
      .select().single();
    if (error) throw error;
    return data;
  },

  async saveJournalEntete(clientId, champs) {
    const { error } = await getSupabase().from('journal_suivi_entete')
      .upsert({ client_id: clientId, ...champs,
                maj_par: Router.userProfile?.id || null, maj_le: new Date().toISOString() },
              { onConflict: 'client_id' });
    if (error) throw error;
  },

  // Bilans d'un client (pour les afficher sur les lignes du journal)
  // Prochain coaching d'un client (agenda), pour le résumé de la fiche
  async getProchainCoaching(clientId) {
    const { data, error } = await getSupabase()
      .from('agenda_creneaux')
      .select('debut, fin, coach_id')
      .eq('client_id', clientId)
      .eq('type', 'coaching')
      .gte('fin', new Date().toISOString())
      .order('debut')
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async getBilansDuClient(clientId) {
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .select('id, semaine, statut, reponses, completed_at')
      .eq('client_id', clientId);
    if (error) throw error;
    return data || [];
  },

  // Clients suivis avec leur journal, pour repérer les retards de suivi
  // (chaque coach ne lit que le journal de ses clients ; les gérants lisent tout)
  async getSuivisPourRetards() {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('id, prenom, nom, date_debut, coach_referent_id, journal_suivi!journal_suivi_client_id_fkey(semaine, fait), journal_suivi_entete!journal_suivi_entete_client_id_fkey(nb_semaines)')
      .eq('role', 'client')
      .neq('actif', false)
      .in('type_client', ['suivi', 'distance']);
    if (error) throw error;
    return data || [];
  },

  // ── Tableau de bord du coach (clients dont il est le référent) ───────────

  // Bilans remplis par les clients, pas encore lus par le coach
  async getBilansATraiter(coachId) {
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .select('id, client_id, semaine, completed_at, client:profiles!bilan_instances_client_id_fkey(prenom, nom, coach_referent_id, actif)')
      .eq('statut', 'complete')
      .eq('coach_lu', false)
      .order('completed_at', { ascending: true });
    if (error) throw error;
    return (data || []).filter(b => b.client?.coach_referent_id === coachId && b.client?.actif !== false);
  },

  // Bilans envoyés, pas encore remplis par les clients. Remise à zéro décidée
  // par Benjamin : on ne compte qu'à partir de la semaine du 12 octobre 2026.
  async getBilansEnAttente(coachId) {
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .select('id, client_id, semaine, created_at, client:profiles!bilan_instances_client_id_fkey(prenom, nom, coach_referent_id, actif)')
      .eq('statut', 'en_attente')
      .gte('semaine', '2026-10-12')
      .order('semaine', { ascending: true });
    if (error) throw error;
    return (data || []).filter(b => b.client?.coach_referent_id === coachId && b.client?.actif !== false);
  },

  // Programmes actifs des clients du coach, avec les semaines cochées au studio
  // tous = true : programmes actifs de tous les clients visibles (page Clients),
  // phases « vues » comprises ; sinon ceux des clients dont je suis le référent
  // clientId : seulement les programmes de ce client (résumé de la fiche)
  async getCyclesClients(coachId, tous = false, clientId = null) {
    let requete = getSupabase()
      .from('client_programmes')
      .select('*, client:profiles!client_programmes_client_id_fkey(prenom, nom, coach_referent_id, actif), client_prog_seances(id, nom, lieu, cardio, seances_studio_semaines(semaine, faite_le))')
      .eq('actif', true);
    if (clientId) requete = requete.eq('client_id', clientId);
    const { data, error } = await requete;
    if (error) throw error;
    const progs = (data || []).filter(p => clientId || (p.client?.actif !== false
      && (tous || (p.client?.coach_referent_id === coachId && !p.fin_vue))));

    // Séances faites à distance (journal d'entraînement des clients concernés)
    // et semaines cardio validées. Lecture par paquets : Supabase renvoie au
    // plus 1 000 lignes par demande.
    const toutLire = async fabrique => {
      const lignes = [];
      for (let de = 0; ; de += 1000) {
        const { data: paquet, error: e } = await fabrique().range(de, de + 999);
        if (e) throw e;
        lignes.push(...(paquet || []));
        if (!paquet || paquet.length < 1000) return lignes;
      }
    };
    const clientIds = [...new Set(progs.map(p => p.client_id))];
    const cardioIds = progs.flatMap(p => (p.client_prog_seances || []).filter(s => s.cardio).map(s => s.id));
    if (clientIds.length) {
      // Plus ancienne date utile : début du programme, ou attribution s'il n'a pas de date
      const debut = progs.map(p => p.date_debut || (p.created_at || '').slice(0, 10)).filter(Boolean).sort()[0];
      const [logs, cardio] = await Promise.all([
        toutLire(() => {
          let q = getSupabase().from('seances_log')
            .select('client_id, programme_id, seance_id, nom_seance, date_seance')
            .in('client_id', clientIds)
            .order('date_seance').order('id');
          return debut ? q.gte('date_seance', debut) : q;
        }),
        cardioIds.length
          ? toutLire(() => getSupabase().from('cardio_validations').select('seance_id, semaine, completed_at').in('seance_id', cardioIds).order('seance_id').order('semaine'))
          : Promise.resolve([]),
      ]);
      for (const p of progs) {
        p._logs = logs.filter(l => l.client_id === p.client_id);
        const ids = new Set((p.client_prog_seances || []).map(s => s.id));
        p._cardio = cardio.filter(v => ids.has(v.seance_id));
      }
    }
    return progs;
  },

  // Plans cardio en cours des clients actifs (tableau de bord : ceux dont je suis le
  // référent ; tous = true : page Clients), avec l'état des séances
  async getCardioPlansEnCours(coachId, tous = false) {
    const { data, error } = await getSupabase().from('cardio_plans')
      .select('id, nom, client_id, client:profiles!cardio_plans_client_id_fkey(prenom, nom, coach_referent_id, actif), cardio_phases(id, nom, ordre, active, cardio_seances(id, ordre, faite, faite_le))')
      .eq('actif', true);
    if (error) throw error;
    return (data || []).filter(p => p.client?.actif !== false && (tous || p.client?.coach_referent_id === coachId));
  },

  // Phase terminée « vue » : elle n'apparaît plus sur le tableau de bord
  async marquerCycleVu(programmeId) {
    const { error } = await getSupabase()
      .from('client_programmes').update({ fin_vue: true }).eq('id', programmeId);
    if (error) throw error;
  },

  // Durée de la phase (grille du studio : « + Ajouter une semaine »)
  async setNbSemainesProgramme(programmeId, nb) {
    const { data, error } = await getSupabase()
      .from('client_programmes').update({ nb_semaines: nb }).eq('id', programmeId).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Modification non autorisée');
  },

  // Client parti (inactif) ou de retour ; un client inactif ne reçoit plus ses bilans
  async setClientActif(clientId, actif) {
    const sb = getSupabase();
    const { error } = await sb.from('profiles').update({ actif }).eq('id', clientId);
    if (error) throw error;
    if (!actif) await sb.from('bilan_assignations').update({ actif: false }).eq('client_id', clientId);
  },

  async getClientsInactifs() {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('*')
      .eq('role', 'client')
      .eq('actif', false)
      .order('prenom');
    if (error) throw error;
    return data || [];
  },

  // Coachings du jour d'un coach, avec le nom du client
  async getCoachingsDuJour(coachId) {
    const debut = new Date(); debut.setHours(0, 0, 0, 0);
    const fin = new Date(debut); fin.setDate(fin.getDate() + 1);
    const { data, error } = await getSupabase()
      .from('agenda_creneaux')
      .select('id, type, debut, fin, client_id, prospect_nom, client:profiles!agenda_creneaux_client_id_fkey(prenom, nom)')
      .eq('coach_id', coachId)
      .in('type', ['coaching', 'prospect'])
      .gte('debut', debut.toISOString())
      .lt('debut', fin.toISOString())
      .order('debut');
    if (error) throw error;
    return data || [];
  },

  // Les n dernières séances d'une série (la plus récente en premier)
  async getDerniersCreneauxSerie(serieId, n = 2) {
    const { data, error } = await getSupabase()
      .from('agenda_creneaux')
      .select('*')
      .eq('serie_id', serieId)
      .order('debut', { ascending: false })
      .limit(n);
    if (error) throw error;
    return data || [];
  },

  async getDernierCreneauSerie(serieId) {
    const { data, error } = await getSupabase()
      .from('agenda_creneaux')
      .select('*')
      .eq('serie_id', serieId)
      .order('debut', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  // Comptes coach (gérants compris), pour choisir un coach référent
  // Prénoms des coachs, lisibles aussi par les clients (fonction prenoms_coachs).
  // Repli sur la lecture des profils tant que la fonction n'existe pas.
  async getPrenomsCoachs() {
    const { data, error } = await getSupabase().rpc('prenoms_coachs');
    if (error) return this.getCoachs();
    return data || [];
  },

  async getCoachs() {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('id, prenom, nom, email, is_gerant')
      .eq('role', 'coach')
      .order('prenom');
    if (error) throw error;
    return data || [];
  },

  // Gérants — équipe (ajout / suppression de coachs, via edge function)
  async manageTeam(body) {
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) throw new Error('Non connecté');

    const res = await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/manage-team`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.error) throw new Error(json.error || json.message || `Erreur serveur (${res.status})`);
    return json; // add : { coachId, password } · remove : { success }
  },

  async deleteClient(profileId) {
    // Suppression complète via edge function (service role requis pour auth.users)
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) throw new Error('Non connecté');

    const res = await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/delete-client`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ profileId }),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
  },

  async updateProfile(id, updates) {
    const { data, error } = await getSupabase()
      .from('profiles')
      .update(updates)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async createClientAccount(email, prenom, nom = '', typeClient = 'suivi') {
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    if (!token) throw new Error('Non connecté');

    const res = await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/invite-client`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ email, prenom, nom, type_client: typeClient }),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json; // { profileId, password }
  },

  // Coach — Plans
  async upsertPlan(plan) {
    const { data, error } = await getSupabase()
      .from('plans_nutritionnels')
      .upsert(plan, { onConflict: 'profile_id,semaine' })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deletePlanRepas(planId) {
    const { error } = await getSupabase()
      .from('plan_repas')
      .delete()
      .eq('plan_id', planId);
    if (error) throw error;
  },

  async insertPlanRepas(rows) {
    const { data, error } = await getSupabase()
      .from('plan_repas')
      .insert(rows)
      .select();
    if (error) throw error;
    return data;
  },

  // Push notifications
  async sendPush(profileId, title, body, url = '/') {
    const session = await getSupabase().auth.getSession();
    const token = session.data.session?.access_token;
    const res = await fetch(`${APP_CONFIG.SUPABASE_URL}/functions/v1/send-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({ profileId, title, body, url }),
    });
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json; // { sent: N }
  },

  async savePushSubscription(profileId, subscription) {
    const { error } = await getSupabase()
      .from('push_subscriptions')
      .upsert({
        profile_id: profileId,
        endpoint:   subscription.endpoint,
        keys:       subscription.keys
      }, { onConflict: 'profile_id,endpoint', ignoreDuplicates: true });
    if (error) throw error;
  },

  async updateActivePlanMacros(profileId, macros) {
    const { error } = await getSupabase()
      .from('plans_nutritionnels')
      .update({
        calories_cible:  macros.calories_cible,
        proteines_cible: macros.proteines_cible,
        glucides_cible:  macros.glucides_cible,
        lipides_cible:   macros.lipides_cible
      })
      .eq('profile_id', profileId)
      .eq('actif', true);
    if (error) throw error;
  },

  async deactivateOtherPlans(profileId, keepSemaine) {
    const { error } = await getSupabase()
      .from('plans_nutritionnels')
      .update({ actif: false })
      .eq('profile_id', profileId)
      .neq('semaine', keepSemaine)
      .eq('actif', true);
    if (error) throw error;
  },

  async getPlansForClient(profileId) {
    const { data, error } = await getSupabase()
      .from('plans_nutritionnels')
      .select('*')
      .eq('profile_id', profileId)
      .order('semaine');
    if (error) throw error;
    return data;
  },

  // Aliments BDD — recherche accent-insensible via RPC (unaccent)
  async searchAliments(query) {
    const { data, error } = await getSupabase()
      .rpc('search_aliments', { q: query });
    // Fallback ilike si le RPC n'est pas encore déployé
    if (error) {
      const { data: d2, error: e2 } = await getSupabase()
        .from('aliments_bdd')
        .select('*')
        .ilike('nom', '%' + query + '%')
        .limit(20);
      if (e2) throw e2;
      return d2 || [];
    }
    return data || [];
  },

  // Activités sportives
  async getActivites(profileId) {
    const { data, error } = await getSupabase()
      .from('activites_sportives')
      .select('*')
      .eq('profile_id', profileId);
    if (error) throw error;
    return data;
  },

  async setActivites(profileId, activites) {
    const { error: delErr } = await getSupabase().from('activites_sportives').delete().eq('profile_id', profileId);
    if (delErr) throw delErr;
    if (activites.length > 0) {
      const rows = activites.map(a => ({ profile_id: profileId, sport: a.sport, duree_minutes: a.duree_minutes, met: a.met }));
      const { error: insErr } = await getSupabase().from('activites_sportives').insert(rows);
      if (insErr) throw insErr;
    }
  },

  // Bilans
  async upsertBilan(bilan) {
    const { data, error } = await getSupabase()
      .from('bilans_hebdo')
      .upsert(bilan, { onConflict: 'profile_id,semaine' })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // Repas enregistrés
  async getSavedMeals(profileId) {
    const { data, error } = await getSupabase()
      .from('repas_enregistres')
      .select('*')
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data;
  },

  async saveMeal(meal) {
    const { data, error } = await getSupabase()
      .from('repas_enregistres')
      .insert(meal)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteSavedMeal(id) {
    const { error } = await getSupabase()
      .from('repas_enregistres')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  async getBilans(profileId) {
    const { data, error } = await getSupabase()
      .from('bilans_hebdo')
      .select('*')
      .eq('profile_id', profileId)
      .order('semaine');
    if (error) throw error;
    return data;
  },

  // Poids journal
  async getPoidsHistory(profileId, limit = 12) {
    const { data, error } = await getSupabase()
      .from('poids_journal')
      .select('*')
      .eq('profile_id', profileId)
      .order('date_entree', { ascending: true })
      .limit(limit);
    if (error) throw error;
    return data || [];
  },

  async logPoids(profileId, date, poids) {
    const { data, error } = await getSupabase()
      .from('poids_journal')
      .upsert({ profile_id: profileId, date_entree: date, poids }, { onConflict: 'profile_id,date_entree' })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // Habitudes
  async getHabitudes(profileId) {
    const { data, error } = await getSupabase()
      .from('habitudes_config')
      .select('*')
      .eq('profile_id', profileId)
      .eq('actif', true)
      .order('position');
    if (error) throw error;
    return data || [];
  },

  async upsertHabitudeConfig(habitude) {
    const { data, error } = await getSupabase()
      .from('habitudes_config')
      .upsert(habitude)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteHabitudeConfig(id) {
    const { error } = await getSupabase()
      .from('habitudes_config')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  async getHabitudesJournal(profileId, date) {
    const { data, error } = await getSupabase()
      .from('habitudes_journal')
      .select('*')
      .eq('profile_id', profileId)
      .eq('date_entree', date);
    if (error) throw error;
    return data || [];
  },

  async getHabitudesJournalRange(profileId, dateFrom, dateTo) {
    const { data, error } = await getSupabase()
      .from('habitudes_journal')
      .select('*')
      .eq('profile_id', profileId)
      .gte('date_entree', dateFrom)
      .lte('date_entree', dateTo)
      .eq('checked', true);
    if (error) throw error;
    return data || [];
  },

  async upsertHabitudeJournal(entry) {
    const { data, error } = await getSupabase()
      .from('habitudes_journal')
      .upsert(entry, { onConflict: 'habitude_id,date_entree' })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // Recettes
  async getRecettes() {
    const { data, error } = await getSupabase()
      .from('recettes')
      .select('*')
      .eq('actif', true)
      .order('position');
    if (error) throw error;
    return data || [];
  },

  // Version allégée (sans ingredients/preparation) pour le chargement initial de la liste
  async getRecettesLite() {
    const { data, error } = await getSupabase()
      .from('recettes')
      .select('id,nom,categorie,actif,position,portions_base,photo_url,base_kcal,base_proteines,base_glucides,base_lipides,protein_boost')
      .eq('actif', true)
      .order('position');
    if (error) throw error;
    return data || [];
  },

  // Détail complet d'une recette (chargé à la demande à l'ouverture du modal)
  async getRecetteDetail(id) {
    const { data, error } = await getSupabase()
      .from('recettes')
      .select('*')
      .eq('id', id)
      .single();
    if (error) throw error;
    return data;
  },

  // Plusieurs recettes complètes (liste de courses)
  async getRecettesDetail(ids) {
    if (!ids.length) return [];
    const { data, error } = await getSupabase().from('recettes').select('*').in('id', ids);
    if (error) throw error;
    return data || [];
  },

  // Toutes les recettes, actives ou non (bibliothèque des coachs)
  async getRecettesCoach() {
    const { data, error } = await getSupabase().from('recettes').select('*').order('position');
    if (error) throw error;
    return data || [];
  },

  async saveRecette(r) {
    const champs = { nom: r.nom, categorie: r.categorie, ingredients: r.ingredients, preparation: r.preparation,
      portions_base: r.portions_base, base_kcal: r.base_kcal, base_proteines: r.base_proteines,
      base_glucides: r.base_glucides, base_lipides: r.base_lipides, protein_boost: r.protein_boost,
      actif: r.actif, position: r.position };
    const q = r.id
      ? getSupabase().from('recettes').update(champs).eq('id', r.id)
      : getSupabase().from('recettes').insert(champs);
    const { data, error } = await q.select().single();
    if (error) throw error;
    return data;
  },

  async setRecetteVisible(id, actif) {
    const { error } = await getSupabase().from('recettes').update({ actif }).eq('id', id);
    if (error) throw error;
  },

  async supprimerRecette(id) {
    const { error } = await getSupabase().from('recettes').delete().eq('id', id);
    if (error) throw error;
  },

  // Aliments par identifiant (recalcul des macros d'une recette)
  async getAlimentsParIds(ids) {
    if (!ids.length) return [];
    const { data, error } = await getSupabase().from('aliments_bdd').select('*').in('id', ids);
    if (error) throw error;
    return data || [];
  },

  // « Ma semaine » : recettes choisies par le client (privé au client)
  async getRecettesSemaine() {
    const { data, error } = await getSupabase().from('recettes_semaine').select('*').order('ajoute_le');
    if (error) throw error;
    return data || [];
  },

  async setRecetteSemaine(recetteId, portions, kcalPortion, plusProteines) {
    const { data, error } = await getSupabase().from('recettes_semaine')
      .upsert({ client_id: Router.userProfile.id, recette_id: recetteId, portions,
                kcal_portion: kcalPortion, plus_proteines: !!plusProteines },
              { onConflict: 'client_id,recette_id' })
      .select().single();
    if (error) throw error;
    return data;
  },

  async retirerRecetteSemaine(recetteId) {
    const { error } = await getSupabase().from('recettes_semaine').delete()
      .eq('client_id', Router.userProfile.id).eq('recette_id', recetteId);
    if (error) throw error;
  },

  async viderRecettesSemaine() {
    const { error } = await getSupabase().from('recettes_semaine').delete().eq('client_id', Router.userProfile.id);
    if (error) throw error;
  },

  // ── Bilan hebdomadaire ────────────────────────────────────────

  // Bibliothèque commune : tous les modèles, quel que soit le coach auteur
  async getBilanTemplates() {
    const { data, error } = await getSupabase()
      .from('bilan_templates')
      .select('*')
      .eq('actif', true)
      .order('created_at');
    if (error) throw error;
    return data || [];
  },

  async upsertBilanTemplate(tpl) {
    const { data, error } = await getSupabase()
      .from('bilan_templates')
      .upsert(tpl)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteBilanTemplate(id) {
    const { error } = await getSupabase()
      .from('bilan_templates')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  async getBilanAssignation(clientId) {
    const { data, error } = await getSupabase()
      .from('bilan_assignations')
      .select('*, bilan_templates(*)')
      .eq('client_id', clientId)
      .maybeSingle();
    if (error) throw error;
    return data;
  },

  async upsertBilanAssignation(assignation) {
    const { data, error } = await getSupabase()
      .from('bilan_assignations')
      .upsert(assignation, { onConflict: 'client_id' })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async removeBilanAssignation(clientId) {
    const { error } = await getSupabase()
      .from('bilan_assignations')
      .delete()
      .eq('client_id', clientId);
    if (error) throw error;
  },

  async ensureBilanInstance(clientId) {
    const sb = getSupabase();
    // Récupérer l'assignation active du client
    const { data: asgn } = await sb
      .from('bilan_assignations')
      .select('*, bilan_templates(*)')
      .eq('client_id', clientId)
      .eq('actif', true)
      .single();
    if (!asgn) return null;

    // ── Clé semaine = LUNDI de la semaine courante (identique au cron) ──────────
    const jourEnvoi  = asgn.jour_envoi  ?? 6;          // 0=dim … 6=sam
    const heureEnvoi = asgn.heure_envoi ?? '08:00';    // "HH:MM"
    const [hh, mm]   = heureEnvoi.split(':').map(Number);
    const now = new Date();

    // Lundi de la semaine courante
    const monday = new Date(now);
    const day    = now.getDay();                       // 0=dim … 6=sam
    monday.setDate(now.getDate() + (day === 0 ? -6 : 1 - day));
    monday.setHours(0, 0, 0, 0);

    // Heure de déclenchement cette semaine = jour_envoi à heure_envoi
    // jour_envoi (0=dim..6=sam) → offset depuis lundi (lundi=0 … dimanche=6)
    const trigger = new Date(monday);
    trigger.setDate(monday.getDate() + (jourEnvoi === 0 ? 6 : jourEnvoi - 1));
    trigger.setHours(hh, mm, 0, 0);

    // Bilan de la semaine pas encore dû → ne rien créer (les semaines passées
    // existent déjà via le cron). Évite les doublons et les bilans prématurés.
    if (now < trigger) return null;

    const semaine = `${monday.getFullYear()}-${String(monday.getMonth()+1).padStart(2,'0')}-${String(monday.getDate()).padStart(2,'0')}`;

    // Upsert sans écraser si déjà existant
    await sb.from('bilan_instances').upsert({
      client_id: clientId,
      coach_id: asgn.coach_id,
      template_id: asgn.template_id,
      semaine,
      questions_snapshot: asgn.bilan_templates?.questions || []
    }, { onConflict: 'client_id,semaine', ignoreDuplicates: true });

    // Retourner l'instance (nouvelle ou existante)
    const { data, error } = await sb
      .from('bilan_instances')
      .select('*')
      .eq('client_id', clientId)
      .eq('semaine', semaine)
      .maybeSingle();
    if (error) return null;
    return data;
  },

  async getPendingBilans(clientId) {
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .select('*')
      .eq('client_id', clientId)
      .eq('statut', 'en_attente')
      .order('semaine');
    if (error) throw error;
    return data || [];
  },

  async getBilanInstancesForCoach(clientId) {
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .select('*')
      .eq('client_id', clientId)
      .order('semaine', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async completeBilan(instanceId, reponses) {
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .update({
        statut: 'complete',
        reponses,
        completed_at: new Date().toISOString()
      })
      .eq('id', instanceId)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // ── Coach Dashboard ───────────────────────────────────────────────────────

  // Tous les clients actifs, quel que soit leur type (page Clients)
  async getTousClientsActifs() {
    const { data, error } = await getSupabase()
      .from('profiles')
      .select('*')
      .eq('role', 'client')
      .neq('actif', false)
      .order('prenom');
    if (error) throw error;
    return data || [];
  },

  // Bilans récents (le plus récent par client sert à la colonne « Bilan »)
  async getBilansRecents(depuis) {
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .select('client_id, semaine, statut, coach_lu, completed_at, reponses')
      .gte('semaine', depuis)
      .order('semaine', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async getAllActivePlans() {
    const { data, error } = await getSupabase()
      .from('plans_nutritionnels')
      .select('profile_id, calories_cible, proteines_cible, glucides_cible, lipides_cible, semaine')
      .eq('actif', true);
    if (error) throw error;
    return data || [];
  },

  async getRecentCompletedBilans(days = 7) {
    const since = new Date();
    since.setDate(since.getDate() - days);
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .select('id, client_id, semaine, completed_at, reponses')
      .eq('statut', 'complete')
      .eq('coach_lu', false)
      .gte('completed_at', since.toISOString())
      .order('completed_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async markBilansAsRead(clientId) {
    const { error } = await getSupabase()
      .from('bilan_instances')
      .update({ coach_lu: true })
      .eq('client_id', clientId)
      .eq('statut', 'complete')
      .eq('coach_lu', false);
    if (error) throw error;
  },

  // ── Coach notes hebdomadaires ─────────────────────────────────────────────
  // Les droits (référent, gérants) sont appliqués par la base
  async getCoachNotesForWeek(semaine) {
    const { data } = await getSupabase()
      .from('coach_notes')
      .select('client_id, semaine, note')
      .eq('semaine', semaine);
    return data || [];
  },

  async getLastPoidsPerClient(clientIds) {
    if (!clientIds?.length) return {};
    const { data } = await getSupabase()
      .from('mesures')
      .select('profile_id, poids, date_entree')
      .in('profile_id', clientIds)
      .not('poids', 'is', null)
      .order('date_entree', { ascending: false });
    const result = {};
    for (const m of (data || [])) {
      if (!result[m.profile_id]) result[m.profile_id] = m;
    }
    return result;
  },

  // Les droits (référent, gérants) sont appliqués par la base
  async getAllBilanAssignations() {
    const { data } = await getSupabase()
      .from('bilan_assignations')
      .select('client_id, actif, template_id');
    return data || [];
  },

  async getCoachNotes(clientId, limit = 16) {
    const { data, error } = await getSupabase()
      .from('coach_notes')
      .select('*')
      .eq('client_id', clientId)
      .order('semaine', { ascending: false })
      .limit(limit);
    if (error) return [];
    return data || [];
  },

  async upsertCoachNote(clientId, coachId, semaine, note) {
    const { data, error } = await getSupabase()
      .from('coach_notes')
      .upsert({ client_id: clientId, coach_id: coachId, semaine, note,
                updated_at: new Date().toISOString() },
               { onConflict: 'client_id,semaine' })
      .select().single();
    if (error) throw error;
    return data;
  },

  async getAllPendingBilans() {
    const { data, error } = await getSupabase()
      .from('bilan_instances')
      .select('id, client_id, semaine')
      .eq('statut', 'en_attente')
      .order('semaine', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async getJournalEntriesForClients(profileIds, dateFrom, dateTo) {
    const { data, error } = await getSupabase()
      .from('journal_entries')
      .select('profile_id, date_entree, calories')
      .in('profile_id', profileIds)
      .gte('date_entree', dateFrom)
      .lte('date_entree', dateTo);
    if (error) throw error;
    return data || [];
  },

  // ── Mesures ───────────────────────────────────────────────────────────────

  async getMesures(profileId, limit = 50) {
    // Récupérer les plus RÉCENTES (desc + limit) puis remettre en ordre
    // chronologique — sinon on tronquait les mesures récentes pour un client de longue date.
    const { data, error } = await getSupabase()
      .from('mesures')
      .select('*')
      .eq('profile_id', profileId)
      .order('date_entree', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data || []).reverse();
  },

  async getMesure(profileId, date) {
    const { data, error } = await getSupabase()
      .from('mesures')
      .select('*')
      .eq('profile_id', profileId)
      .eq('date_entree', date)
      .single();
    if (error && error.code !== 'PGRST116') throw error;
    return data || null;
  },

  // Mise à jour sécurisée du poids seul (ne touche pas les autres colonnes mesures)
  async updateMesurePoids(profileId, dateEntree, poids) {
    const sb = getSupabase();
    const { data: existing } = await sb.from('mesures')
      .select('*').eq('profile_id', profileId).eq('date_entree', dateEntree).maybeSingle();
    const { data, error } = await sb.from('mesures')
      .upsert({
        ...(existing || {}),
        profile_id:  profileId,
        date_entree: dateEntree,
        poids,
      }, { onConflict: 'profile_id,date_entree' })
      .select().single();
    if (error) throw error;
    return data;
  },

  async upsertMesure(mesure) {
    const { data, error } = await getSupabase()
      .from('mesures')
      .upsert(mesure, { onConflict: 'profile_id,date_entree' })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // Coach : lire les mesures d'un client
  async getClientMesures(clientId, limit = 50) {
    const { data, error } = await getSupabase()
      .from('mesures')
      .select('*')
      .eq('profile_id', clientId)
      .order('date_entree', { ascending: true })
      .limit(limit);
    if (error) throw error;
    return data || [];
  },

  // ── Storage photos mesures ────────────────────────────────────────────────

  async uploadMesurePhoto(profileId, date, file) {
    const ext  = file.name.split('.').pop().toLowerCase() || 'jpg';
    const path = `${profileId}/${date}/${Date.now()}.${ext}`;
    const { data, error } = await getSupabase()
      .storage
      .from('mesures')
      .upload(path, file, { upsert: false });
    if (error) throw error;
    return data.path;
  },

  async getMesurePhotoUrl(path) {
    const { data, error } = await getSupabase()
      .storage
      .from('mesures')
      .createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  },

  async deleteMesurePhoto(path) {
    const { error } = await getSupabase()
      .storage
      .from('mesures')
      .remove([path]);
    if (error) throw error;
  },

  // ── Entraînement — Bibliothèque d'exercices ───────────────────────────────

  async getExercicesBdd(muscle = null) {
    let q = getSupabase()
      .from('exercices_bdd')
      .select('*')
      .order('muscle_principal')
      .order('nom');
    if (muscle) q = q.eq('muscle_principal', muscle);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  },

  async upsertExercice(ex) {
    const { data, error } = await getSupabase()
      .from('exercices_bdd')
      .upsert(ex)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteExercice(id) {
    const { error } = await getSupabase()
      .from('exercices_bdd')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  // ── Entraînement — Templates de programme ────────────────────────────────

  // Bibliothèque commune : tous les modèles, quel que soit le coach auteur
  async getProgTemplates() {
    const { data, error } = await getSupabase()
      .from('prog_templates')
      .select('*')
      .eq('actif', true)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async getProgTemplateWithSeances(templateId) {
    const sb = getSupabase();
    const { data: tpl, error: e1 } = await sb
      .from('prog_templates')
      .select('*')
      .eq('id', templateId)
      .single();
    if (e1) throw e1;

    const { data: seances, error: e2 } = await sb
      .from('prog_template_seances')
      .select('*, prog_template_exercices(*, exercices_bdd(*))')
      .eq('template_id', templateId)
      .order('ordre');
    if (e2) throw e2;

    tpl.seances = (seances || []).map(s => ({
      ...s,
      exercices: (s.prog_template_exercices || []).sort((a, b) => a.ordre - b.ordre),
    }));
    return tpl;
  },

  async upsertProgTemplate(tpl) {
    const { data, error } = await getSupabase()
      .from('prog_templates')
      .upsert(tpl)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteProgTemplate(id) {
    const { error } = await getSupabase()
      .from('prog_templates')
      .update({ actif: false })
      .eq('id', id);
    if (error) throw error;
  },

  async saveTemplateSeances(templateId, seances) {
    const sb = getSupabase();
    // Supprimer toutes les séances existantes (cascade sur exercices) ; en cas d'échec
    // on s'arrête, sinon les séances seraient réinsérées en double
    const { error: ed } = await sb.from('prog_template_seances').delete().eq('template_id', templateId);
    if (ed) throw ed;
    if (!seances || !seances.length) return [];

    const result = [];
    for (let i = 0; i < seances.length; i++) {
      const s = seances[i];
      const seanceRow = {
        template_id: templateId,
        nom:         s.nom || ('Séance ' + (i + 1)),
        jour:        s.jour ?? 0,
        ordre:       i,
        notes_coach: s.notes_coach || null,
      };
      if (s.cardio) { seanceRow.cardio = true; seanceRow.cardio_weeks = s.cardio_weeks || []; }
      const { data: seanceData, error: e1 } = await sb
        .from('prog_template_seances')
        .insert(seanceRow)
        .select()
        .single();
      if (e1) throw e1;

      if (s.exercices && s.exercices.length) {
        const rows = s.exercices.map((ex, j) => {
          const row = {
            seance_id:       seanceData.id,
            exercice_id:     ex.exercice_id,
            ordre:           j,
            type_effort:     ex.type_effort || 'reps',
            series:          ex.series ?? 3,
            reps_cible:      ex.reps_cible || '10',
            charge_cible:    ex.charge_cible || null,
            repos_secondes:  ex.repos_secondes ?? 90,
            superset_groupe: ex.superset_groupe || null,
            series_data:     ex.series_data || null,
            notes:           ex.notes || null,
          };
          if (ex.reps_secondaire)          row.reps_secondaire = ex.reps_secondaire;
          if (ex.repos_intra_sec != null)  row.repos_intra_sec = ex.repos_intra_sec;
          return row;
        });
        const { error: e2 } = await sb.from('prog_template_exercices').insert(rows);
        if (e2) throw e2;
      }
      result.push(seanceData);
    }
    return result;
  },

  // ── Entraînement — Programme client ──────────────────────────────────────

  async getClientProgrammes(clientId) {
    const { data, error } = await getSupabase()
      .from('client_programmes')
      .select('*, client_prog_seances(*, client_prog_exercices(*, exercices_bdd(*)))')
      .eq('client_id', clientId)
      .eq('actif', true)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(p => ({
      ...p,
      seances: (p.client_prog_seances || []).sort((a, b) => a.ordre - b.ordre).map(s => ({
        ...s,
        exercices: (s.client_prog_exercices || []).sort((a, b) => a.ordre - b.ordre),
      })),
    }));
  },

  async getClientSeance(seanceId) {
    const { data, error } = await getSupabase()
      .from('client_prog_seances')
      .select('*, client_prog_exercices(*, exercices_bdd(*))')
      .eq('id', seanceId)
      .single();
    if (error) throw error;
    return {
      ...data,
      exercices: (data.client_prog_exercices || []).sort((a, b) => a.ordre - b.ordre),
    };
  },

  async getClientProgrammeActif(clientId) {
    const { data, error } = await getSupabase()
      .from('client_programmes')
      .select('*, client_prog_seances(*, client_prog_exercices(*, exercices_bdd(*)))')
      .eq('client_id', clientId)
      .eq('actif', true)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      ...data,
      seances: (data.client_prog_seances || []).sort((a, b) => a.ordre - b.ordre).map(s => ({
        ...s,
        exercices: (s.client_prog_exercices || []).sort((a, b) => a.ordre - b.ordre),
      })),
    };
  },

  // Tous les programmes actifs d'un client (multi-programmes)
  async getClientProgrammesActifs(clientId) {
    const { data, error } = await getSupabase()
      .from('client_programmes')
      .select('*, client_prog_seances(*, client_prog_exercices(*, exercices_bdd(*)))')
      .eq('client_id', clientId)
      .eq('actif', true)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return (data || []).map(p => ({
      ...p,
      seances: (p.client_prog_seances || []).sort((a, b) => a.ordre - b.ordre).map(s => ({
        ...s,
        exercices: (s.client_prog_exercices || []).sort((a, b) => a.ordre - b.ordre),
      })),
    }));
  },

  // Un programme client précis par id (pour l'éditeur)
  async getClientProgrammeById(progId) {
    const { data, error } = await getSupabase()
      .from('client_programmes')
      .select('*, client_prog_seances(*, client_prog_exercices(*, exercices_bdd(*)))')
      .eq('id', progId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      ...data,
      seances: (data.client_prog_seances || []).sort((a, b) => a.ordre - b.ordre).map(s => ({
        ...s,
        exercices: (s.client_prog_exercices || []).sort((a, b) => a.ordre - b.ordre),
      })),
    };
  },

  // lieux : { [id de séance du modèle]: 'studio' | 'distance' | 'exclue' } (distance par défaut ;
  //          une séance « exclue » n'est pas copiée chez le client)
  async assignProgrammeFromTemplate(template, clientId, coachId, dateDebut = null, deactivateOthers = false, lieux = {}) {
    const sb = getSupabase();
    // Multi-programmes : par défaut on AJOUTE (ne désactive pas les autres)
    if (deactivateOthers) {
      await sb.from('client_programmes')
        .update({ actif: false })
        .eq('client_id', clientId)
        .eq('actif', true);
    }

    // Créer le programme client
    const { data: prog, error: e1 } = await sb
      .from('client_programmes')
      .insert({
        client_id:   clientId,
        coach_id:    coachId,
        template_id: template.id,
        nom:         template.nom,
        consignes:   template.consignes || null,
        date_debut:  dateDebut,
        nb_semaines: template.nb_semaines || 4,
        actif:       true,
      })
      .select()
      .single();
    if (e1) throw e1;

    // Copier séances et exercices
    const seancesGardees = (template.seances || []).filter(s => lieux[s.id] !== 'exclue');
    for (const s of seancesGardees) {
      const seanceRow = {
        programme_id: prog.id,
        nom:          s.nom,
        jour:         s.jour ?? 0,
        ordre:        s.ordre ?? 0,
        notes_coach:  s.notes_coach || null,
        lieu:         lieux[s.id] === 'studio' ? 'studio' : 'distance',
      };
      if (s.cardio) { seanceRow.cardio = true; seanceRow.cardio_weeks = s.cardio_weeks || []; }
      let seance, e2;
      ({ data: seance, error: e2 } = await sb.from('client_prog_seances').insert(seanceRow).select().single());
      if (e2 && s.cardio) { // compat avant migration
        delete seanceRow.cardio; delete seanceRow.cardio_weeks;
        ({ data: seance, error: e2 } = await sb.from('client_prog_seances').insert(seanceRow).select().single());
      }
      if (e2) throw e2;

      for (const ex of (s.exercices || [])) {
        const exRow = {
          seance_id:       seance.id,
          exercice_id:     ex.exercice_id,
          ordre:           ex.ordre ?? 0,
          type_effort:     ex.type_effort || 'reps',
          series:          ex.series ?? 3,
          reps_cible:      ex.reps_cible || '10',
          charge_cible:    ex.charge_cible || null,
          repos_secondes:  ex.repos_secondes ?? 90,
          superset_groupe: ex.superset_groupe || null,
          series_data:     ex.series_data || null,
          notes:           ex.notes || null,
        };
        if (ex.reps_secondaire)         exRow.reps_secondaire = ex.reps_secondaire;
        if (ex.repos_intra_sec != null) exRow.repos_intra_sec = ex.repos_intra_sec;
        let { error: ee } = await sb.from('client_prog_exercices').insert(exRow);
        if (ee) { // compat avant migration 2e effort
          delete exRow.reps_secondaire; delete exRow.repos_intra_sec;
          ({ error: ee } = await sb.from('client_prog_exercices').insert(exRow));
        }
        if (ee) throw ee;
      }
    }
    return prog;
  },

  async saveClientProgrammeNom(programmeId, nom) {
    const { error } = await getSupabase()
      .from('client_programmes')
      .update({ nom })
      .eq('id', programmeId);
    if (error) throw error;
  },

  async saveClientProgrammeConsignes(programmeId, consignes) {
    const { error } = await getSupabase()
      .from('client_programmes')
      .update({ consignes: consignes || null })
      .eq('id', programmeId);
    if (error) throw error;
  },

  // Sauvegarde les séances/exercices d'un programme client sans toucher le template
  // Préserve les IDs des séances existantes pour ne pas casser l'historique (seances_log)
  async saveClientProgrammeSeances(programmeId, seances) {
    const sb = getSupabase();
    // Une lecture ratée (réseau) ne doit jamais conduire à tout recréer en double
    const { data: existing, error: le } = await sb
      .from('client_prog_seances').select('id').eq('programme_id', programmeId);
    if (le) throw le;
    const existingIds = new Set((existing || []).map(s => s.id));
    const keepIds     = new Set();
    // Exercices du programme, toutes séances confondues : un exercice déplacé vers
    // une autre séance garde son identifiant (saisies de la grille, historique)
    const { data: exProg, error: lxe } = existingIds.size
      ? await sb.from('client_prog_exercices').select('id').in('seance_id', [...existingIds])
      : { data: [] };
    if (lxe) throw lxe;
    // Colonne cardio absente (base ancienne) : seul cas où l'on réessaie sans elle
    const sansCardio = err => /cardio/i.test(err?.message || '');
    const exIds    = new Set((exProg || []).map(e => e.id));
    const exGardes = new Set();

    for (let i = 0; i < seances.length; i++) {
      const s = seances[i];
      let seanceId;

      const seanceFields = { nom: s.nom, jour: s.jour ?? 0, ordre: i, notes_coach: s.notes_coach || null };
      if (s.cardio) { seanceFields.cardio = true; seanceFields.cardio_weeks = s.cardio_weeks || []; }
      else          { seanceFields.cardio = false; seanceFields.cardio_weeks = []; }

      if (s.id && existingIds.has(s.id)) {
        const { error: ue } = await sb.from('client_prog_seances')
          .update(seanceFields).eq('id', s.id);
        // Compat avant migration : retry sans les champs cardio si colonne absente
        if (ue && sansCardio(ue)) {
          delete seanceFields.cardio; delete seanceFields.cardio_weeks;
          const { error: ue2 } = await sb.from('client_prog_seances').update(seanceFields).eq('id', s.id);
          if (ue2) throw ue2;
        } else if (ue) throw ue;
        seanceId = s.id;
      } else {
        let ns, error;
        ({ data: ns, error } = await sb.from('client_prog_seances')
          .insert({ programme_id: programmeId, ...seanceFields }).select().single());
        if (error && sansCardio(error)) { delete seanceFields.cardio; delete seanceFields.cardio_weeks;
          ({ data: ns, error } = await sb.from('client_prog_seances')
            .insert({ programme_id: programmeId, ...seanceFields }).select().single()); }
        if (error) throw error;
        seanceId = ns.id;
      }
      keepIds.add(seanceId);

      // Exercices : mis à jour sur place (les saisies de la grille du studio et
      // l'historique y sont rattachés) ; seuls les exercices retirés sont supprimés
      for (let j = 0; j < s.exercices.length; j++) {
        const ex = s.exercices[j];
        const exRow = {
          seance_id:       seanceId,
          exercice_id:     ex.exercice_id,
          ordre:           j,
          type_effort:     ex.type_effort || 'reps',
          series:          ex.series ?? 3,
          reps_cible:      ex.reps_cible || '10',
          charge_cible:    ex.charge_cible || null,
          repos_secondes:  ex.repos_secondes ?? 90,
          superset_groupe: ex.superset_groupe || null,
          series_data:     ex.series_data || null,
          notes:           ex.notes || null,
        };
        exRow.reps_secondaire = ex.reps_secondaire || null;
        exRow.repos_intra_sec = ex.repos_intra_sec ?? null;
        if (ex.id && exIds.has(ex.id) && !exGardes.has(ex.id)) {
          const { error: ee } = await sb.from('client_prog_exercices').update(exRow).eq('id', ex.id);
          if (ee) throw ee;
          exGardes.add(ex.id);
        } else {
          const { error: ee } = await sb.from('client_prog_exercices').insert(exRow);
          if (ee) throw ee;
        }
      }
    }
    const exRetires = [...exIds].filter(id => !exGardes.has(id));
    if (exRetires.length) {
      const { error: de } = await sb.from('client_prog_exercices').delete().in('id', exRetires);
      if (de) throw de;
    }
    // Supprimer les séances retirées
    for (const id of existingIds) {
      if (!keepIds.has(id)) {
        const { error: dse } = await sb.from('client_prog_seances').delete().eq('id', id);
        if (dse) throw dse;
      }
    }
  },

  async setSeanceLieu(seanceId, lieu) {
    const { error } = await getSupabase()
      .from('client_prog_seances')
      .update({ lieu })
      .eq('id', seanceId);
    if (error) throw error;
  },

  // ── Grille de séance au studio ───────────────────────────────────────────

  // Séance (avec son programme et ses exercices), semaines cochées et saisies.
  // client = true : charges et répétitions seulement, jamais la remarque du coach
  // (fonction charges_studio_client ; repli tant qu'elle n'existe pas)
  async getGrilleStudio(seanceId, client = false) {
    const sb = getSupabase();
    const { data: seance, error } = await sb
      .from('client_prog_seances')
      .select('*, client_programmes(id, nom, client_id, nb_semaines, date_debut, consignes), client_prog_exercices(*, exercices_bdd(nom, youtube_url))')
      .eq('id', seanceId)
      .single();
    if (error) throw error;
    const exercices = (seance.client_prog_exercices || []).sort((a, b) => a.ordre - b.ordre);
    const ids = exercices.map(e => e.id);
    const lireSaisies = async () => {
      if (!ids.length) return { data: [] };
      if (!client) return sb.from('seances_studio_saisies').select('*').in('exercice_id', ids);
      const r = await sb.rpc('charges_studio_client', { p_exercices: ids });
      if (!r.error) return r;
      return sb.from('seances_studio_saisies').select('exercice_id, semaine, charge, reps').in('exercice_id', ids);
    };
    const [{ data: semaines, error: e1 }, { data: saisies, error: e2 }] = await Promise.all([
      sb.from('seances_studio_semaines').select('*').eq('seance_id', seanceId),
      lireSaisies(),
    ]);
    if (e1) throw e1;
    if (e2) throw e2;
    return { seance, exercices, semaines: semaines || [], saisies: saisies || [] };
  },

  // Exercices d'une séance client, modifiés depuis la grille du studio
  async updateClientExercice(id, patch) {
    const { data, error } = await getSupabase()
      .from('client_prog_exercices')
      .update(patch)
      .eq('id', id)
      .select('*, exercices_bdd(nom, youtube_url)')
      .single();
    if (error) throw error;
    return data;
  },

  async insertClientExercice(row) {
    const { data, error } = await getSupabase()
      .from('client_prog_exercices')
      .insert(row)
      .select('*, exercices_bdd(nom, youtube_url)')
      .single();
    if (error) throw error;
    return data;
  },

  async deleteClientExercice(id) {
    const { error } = await getSupabase()
      .from('client_prog_exercices')
      .delete()
      .eq('id', id);
    if (error) throw error;
  },

  // Coche (ou décoche) une semaine d'une séance au studio
  async setSemaineStudio(seanceId, semaine, faite) {
    const sb = getSupabase();
    if (faite) {
      const { data, error } = await sb.from('seances_studio_semaines')
        .upsert({ seance_id: seanceId, semaine, faite: true, faite_le: formatDate(new Date()),
                  coach_id: Router.userProfile?.id || null, maj_le: new Date().toISOString() },
                { onConflict: 'seance_id,semaine' })
        .select().single();
      if (error) throw error;
      return data;
    }
    const { error } = await sb.from('seances_studio_semaines')
      .delete().eq('seance_id', seanceId).eq('semaine', semaine);
    if (error) throw error;
    return null;
  },

  // Charge, reps et remarque d'un exercice pour une semaine
  async saveSaisieStudio(exerciceId, semaine, champs) {
    const { error } = await getSupabase().from('seances_studio_saisies')
      .upsert({ exercice_id: exerciceId, semaine, ...champs,
                maj_par: Router.userProfile?.id || null, maj_le: new Date().toISOString() },
              { onConflict: 'exercice_id,semaine' });
    if (error) throw error;
  },

  // Toutes les semaines cochées des séances au studio d'un client (vue d'ensemble)
  async getSemainesStudioClient(clientId) {
    const { data, error } = await getSupabase()
      .from('seances_studio_semaines')
      .select('semaine, faite_le, seance_id, client_prog_seances!inner(nom, ordre, client_programmes!inner(client_id))')
      .eq('client_prog_seances.client_programmes.client_id', clientId);
    if (error) throw error;
    return data || [];
  },

  // ── Profil coaching (réservé aux coachs) ─────────────────────────────────

  // Réglages des notifications d'un client (sans ligne : tout est activé)
  async getNotificationsClient(clientId) {
    const { data, error } = await getSupabase()
      .from('notifications_client').select('*').eq('client_id', clientId).maybeSingle();
    if (error) throw error;
    return { bilan: true, rappel_bilan: true, journal: true, habitudes: true, plan: true, ...(data || {}) };
  },

  async saveNotificationsClient(clientId, champs) {
    const { error } = await getSupabase().from('notifications_client')
      .upsert({ client_id: clientId, ...champs, maj_par: Router.userProfile?.id || null, maj_le: new Date().toISOString() },
              { onConflict: 'client_id' });
    if (error) throw error;
  },

  // La notification d'un nouveau plan est-elle autorisée pour ce client ?
  async notificationActive(clientId, cle) {
    try { return (await this.getNotificationsClient(clientId))[cle] !== false; } catch (_) { return true; }
  },

  // ── Plans cardio (modèles de la bibliothèque et plans des clients) ─────────
  // cote = 'modele' (bibliothèque) ou 'plan' (client) : mêmes écrans, tables différentes
  _cardioTables(cote) {
    return cote === 'modele'
      ? { racine: 'cardio_modeles', phases: 'cardio_modele_phases', seances: 'cardio_modele_seances', cle: 'modele_id' }
      : { racine: 'cardio_plans', phases: 'cardio_phases', seances: 'cardio_seances', cle: 'plan_id' };
  },

  async getCardioModeles() {
    const { data, error } = await getSupabase().from('cardio_modeles')
      .select('id, nom, description, cree_le, cardio_modele_phases(id, cardio_modele_seances(id))')
      .eq('actif', true).order('nom');
    if (error) throw error;
    return data || [];
  },

  // Modèle ou plan complet : phases triées, séances triées
  async getCardio(cote, id) {
    const t = this._cardioTables(cote);
    const { data, error } = await getSupabase().from(t.racine)
      .select(`*, ${t.phases}(*, ${t.seances}(*))`).eq('id', id).single();
    if (error) throw error;
    data.phases = (data[t.phases] || []).sort((a, b) => a.ordre - b.ordre).map(ph => ({
      ...ph, seances: (ph[t.seances] || []).sort((a, b) => a.ordre - b.ordre),
    }));
    return data;
  },

  async creerCardioModele(nom) {
    const sb = getSupabase();
    const { data: m, error } = await sb.from('cardio_modeles').insert({ nom }).select().single();
    if (error) throw error;
    const ph = await this.ajouterCardioPhase('modele', m.id, 'Phase 1', 0);
    await this.ajouterCardioSeance('modele', ph.id, 0);
    return m;
  },

  async majCardioRacine(cote, id, patch) {
    const { error } = await getSupabase().from(this._cardioTables(cote).racine).update(patch).eq('id', id);
    if (error) throw error;
  },

  async dupliquerCardioModele(id) {
    const { data, error } = await getSupabase().rpc('dupliquer_modele_cardio', { p_modele: id });
    if (error) throw error;
    return data;
  },

  async attribuerPlanCardio(modeleId, clientId, lieu = 'studio') {
    const { data, error } = await getSupabase().rpc('attribuer_plan_cardio', { p_modele: modeleId, p_client: clientId, p_lieu: lieu });
    if (error) throw error;
    return data;
  },

  // Côté client : ses plans cardio « distance » en cours (sans les notes internes)
  async getMesPlansCardio() {
    const { data, error } = await getSupabase().rpc('plans_cardio_client');
    if (error) throw error;
    return data || [];
  },

  async cocherSeanceCardio(seanceId, faite) {
    const { error } = await getSupabase().rpc('cocher_seance_cardio', { p_seance: seanceId, p_faite: faite });
    if (error) throw error;
  },

  // Plans cardio d'un client (en cours et archivés), avec l'état des séances
  async getCardioPlans(clientId) {
    const { data, error } = await getSupabase().from('cardio_plans')
      .select('id, nom, actif, lieu, cree_le, cardio_phases(id, nom, ordre, active, cardio_seances(id, ordre, titre, faite, faite_le))')
      .eq('client_id', clientId).order('cree_le', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async ajouterCardioPhase(cote, parentId, nom, ordre) {
    const t = this._cardioTables(cote);
    const { data, error } = await getSupabase().from(t.phases).insert({ [t.cle]: parentId, nom, ordre }).select().single();
    if (error) throw error;
    return data;
  },

  async majCardioPhase(cote, id, patch) {
    const { error } = await getSupabase().from(this._cardioTables(cote).phases).update(patch).eq('id', id);
    if (error) throw error;
  },

  async supprimerCardioPhase(cote, id) {
    const { error } = await getSupabase().from(this._cardioTables(cote).phases).delete().eq('id', id);
    if (error) throw error;
  },

  async ajouterCardioSeance(cote, phaseId, ordre) {
    const { data, error } = await getSupabase().from(this._cardioTables(cote).seances)
      .insert({ phase_id: phaseId, ordre }).select().single();
    if (error) throw error;
    return data;
  },

  async majCardioSeance(cote, id, patch) {
    const champs = cote === 'plan' ? { ...patch, maj_le: new Date().toISOString() } : patch;
    const { error } = await getSupabase().from(this._cardioTables(cote).seances).update(champs).eq('id', id);
    if (error) throw error;
  },

  async supprimerCardioSeance(cote, id) {
    const { error } = await getSupabase().from(this._cardioTables(cote).seances).delete().eq('id', id);
    if (error) throw error;
  },

  async getFicheCoach(clientId) {
    const { data, error } = await getSupabase()
      .from('fiche_coach').select('*').eq('client_id', clientId).maybeSingle();
    if (error) throw error;
    return data;
  },

  async saveFicheCoach(clientId, champs) {
    const { error } = await getSupabase().from('fiche_coach')
      .upsert({ client_id: clientId, ...champs,
                maj_par: Router.userProfile?.id || null, maj_le: new Date().toISOString() },
              { onConflict: 'client_id' });
    if (error) throw error;
  },

  // Notes de passation entre coachs (jamais visibles du client)
  async getNotesPassation(clientId) {
    const { data, error } = await getSupabase().from('notes_passation')
      .select('id, texte, created_at, coach_id').eq('client_id', clientId).eq('archivee', false)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  async ajouterNotePassation(clientId, texte) {
    const { error } = await getSupabase().from('notes_passation').insert({ client_id: clientId, texte });
    if (error) throw error;
  },

  async archiverNotePassation(id) {
    const { error } = await getSupabase().from('notes_passation').update({ archivee: true }).eq('id', id);
    if (error) throw error;
  },

  // Clients (parmi ceux donnés) qui ont au moins une note de passation en cours
  async clientsAvecNotePassation(clientIds) {
    if (!clientIds.length) return new Map();
    const { data, error } = await getSupabase().from('notes_passation')
      .select('client_id, texte, created_at').in('client_id', clientIds).eq('archivee', false)
      .order('created_at', { ascending: false });
    if (error) throw error;
    const m = new Map();
    (data || []).forEach(n => { if (!m.has(n.client_id)) m.set(n.client_id, n.texte); });
    return m;
  },

  // Nouvelle date de début (et retour du cycle dans le tableau de bord)
  async redemarrerProgramme(programmeId, dateDebut) {
    const { error } = await getSupabase().from('client_programmes')
      .update({ date_debut: dateDebut, fin_vue: false }).eq('id', programmeId);
    if (error) throw error;
  },

  // Programmes archivés d'un client (retirés : actif = false), le plus récent d'abord
  async getClientProgrammesArchives(clientId) {
    const { data, error } = await getSupabase()
      .from('client_programmes')
      .select('id, nom, date_debut, created_at, nb_semaines, client_prog_seances(id)')
      .eq('client_id', clientId)
      .eq('actif', false)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  },

  // Suppression définitive d'un programme archivé (séances, exercices et grille du studio avec).
  // Les séances déjà faites par le client restent dans son historique.
  async supprimerClientProgramme(programmeId) {
    const { data, error } = await getSupabase()
      .from('client_programmes').delete().eq('id', programmeId).eq('actif', false).select('id');
    if (error) {
      if (error.code === '23503') throw new Error('des séances faites par le client y sont encore rattachées, impossible de le supprimer pour l\'instant');
      throw error;
    }
    if (!data?.length) throw new Error('programme introuvable ou pas archivé');
  },

  async supprimerCardioPlan(planId) {
    const { data, error } = await getSupabase()
      .from('cardio_plans').delete().eq('id', planId).eq('actif', false).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('plan introuvable ou pas archivé');
  },

  async reactiverClientProgramme(programmeId) {
    const { error } = await getSupabase()
      .from('client_programmes')
      .update({ actif: true, fin_vue: false })
      .eq('id', programmeId);
    if (error) throw error;
  },

  // Séances faites par un client depuis une date, avec les séries (par paquets de 1 000)
  async getSeancesLogDepuis(clientId, depuis) {
    const lignes = [];
    for (let de = 0; ; de += 1000) {
      const { data, error } = await getSupabase()
        .from('seances_log')
        .select('id, programme_id, seance_id, nom_seance, date_seance, seances_log_sets(exercice_id, client_prog_exercice_id, ordre, type_effort, sets_data)')
        .eq('client_id', clientId)
        .gte('date_seance', depuis)
        .order('date_seance', { ascending: true })
        .range(de, de + 999);
      if (error) throw error;
      lignes.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    return lignes;
  },

  async deactivateClientProgramme(programmeId) {
    const { error } = await getSupabase()
      .from('client_programmes')
      .update({ actif: false })
      .eq('id', programmeId);
    if (error) throw error;
  },

  // ── Entraînement — Logs de séances ───────────────────────────────────────

  async getSeancesLog(clientId, limit = 30) {
    const { data, error } = await getSupabase()
      .from('seances_log')
      .select('*, seances_log_sets(*, exercices_bdd(nom, muscle_principal))')
      .eq('client_id', clientId)
      .order('date_seance', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data || [];
  },

  async getSeancesLogRange(clientId, dateFrom, dateTo) {
    const { data, error } = await getSupabase()
      .from('seances_log')
      .select('*, seances_log_sets(ordre, type_effort, sets_data, exercices_bdd(nom))')
      .eq('client_id', clientId)
      .gte('date_seance', dateFrom)
      .lte('date_seance', dateTo)
      .order('date_seance', { ascending: false });
    if (error) return [];
    return data || [];
  },

  // Retourne { sets: { exercice_id: sets_data[] }, notes: { exercice_id: note_client } }
  async getLastSetsPerExo(profileId, exerciceIds) {
    if (!exerciceIds?.length) return { sets: {}, notes: {} };
    const { data, error } = await getSupabase()
      .from('seances_log')
      .select('date_seance, seances_log_sets(exercice_id, sets_data, note_client)')
      .eq('client_id', profileId)
      .order('date_seance', { ascending: false })
      .limit(20);
    if (error) return { sets: {}, notes: {} };
    const sets  = {};
    const notes = {};
    for (const log of (data || [])) {
      for (const s of (log.seances_log_sets || [])) {
        if (exerciceIds.includes(s.exercice_id) && !sets[s.exercice_id]) {
          sets[s.exercice_id]  = s.sets_data || [];
          notes[s.exercice_id] = s.note_client || null;
        }
      }
      if (Object.keys(sets).length === exerciceIds.length) break;
    }
    return { sets, notes };
  },

  // Séance commencée (côté client) : gardée dans la base jusqu'à l'enregistrement
  async getSeanceEnCours(clientId, seanceId) {
    const { data, error } = await getSupabase()
      .from('seances_en_cours').select('etat, maj_le')
      .eq('client_id', clientId).eq('seance_id', seanceId).maybeSingle();
    if (error) throw error;
    return data;
  },

  async getSeancesEnCours(clientId) {
    const { data, error } = await getSupabase()
      .from('seances_en_cours').select('seance_id, maj_le').eq('client_id', clientId);
    if (error) throw error;
    return data || [];
  },

  async saveSeanceEnCours(clientId, seanceId, etat) {
    const { error } = await getSupabase()
      .from('seances_en_cours')
      .upsert({ client_id: clientId, seance_id: seanceId, etat, maj_le: new Date().toISOString() });
    if (error) throw error;
  },

  async deleteSeanceEnCours(clientId, seanceId) {
    const { error } = await getSupabase()
      .from('seances_en_cours').delete().eq('client_id', clientId).eq('seance_id', seanceId);
    if (error) throw error;
  },

  async upsertSeanceLog(log) {
    const { data, error } = await getSupabase()
      .from('seances_log')
      .upsert(log)
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async saveSeanceSets(logId, sets) {
    const sb = getSupabase();
    // Supprimer les sets existants pour ce log
    await sb.from('seances_log_sets').delete().eq('log_id', logId);
    if (!sets || !sets.length) return;
    const rows = sets.map((s, i) => {
      const row = {
        log_id:                    logId,
        exercice_id:               s.exercice_id,
        client_prog_exercice_id:   null,
        ordre:                     i,
        type_effort:               s.type_effort || 'reps',
        sets_data:                 s.sets_data || [],
      };
      if (s.note_client) row.note_client = s.note_client;
      return row;
    });
    const { error } = await sb.from('seances_log_sets').insert(rows);
    if (error) throw error;
  },

  async getCoachClientSeancesLog(clientId, limit = 20) {
    const { data, error } = await getSupabase()
      .from('seances_log')
      .select('*, seances_log_sets(*, exercices_bdd(nom,muscle_principal))')
      .eq('client_id', clientId)
      .order('date_seance', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return data || [];
  },

  // ── Validations cardio ────────────────────────────────────────────────────
  async getCardioValidations(clientId) {
    const { data } = await getSupabase()
      .from('cardio_validations')
      .select('*')
      .eq('client_id', clientId)
      .order('completed_at', { ascending: false });
    return data || [];
  },

  async validateCardio(clientId, seanceId, semaine, ressenti, note) {
    const { data, error } = await getSupabase()
      .from('cardio_validations')
      .upsert({
        client_id:     clientId,
        seance_id:     seanceId,
        semaine,
        note_ressenti: ressenti || null,
        note_client:   note || null,
        completed_at:  new Date().toISOString(),
      }, { onConflict: 'client_id,seance_id,semaine' })
      .select().single();
    if (error) throw error;
    return data;
  },

  async getCardioValidationsForCoach(clientId, limit = 40) {
    const { data } = await getSupabase()
      .from('cardio_validations')
      .select('*')
      .eq('client_id', clientId)
      .order('completed_at', { ascending: false })
      .limit(limit);
    return data || [];
  },

  // ── Formations ────────────────────────────────────────────────────────────

  // Bibliothèque commune : toutes les formations, quel que soit le coach auteur
  async getFormations() {
    const { data, error } = await getSupabase()
      .from('formations')
      .select('*, formation_modules(*, formation_lecons(*))')
      .order('created_at');
    if (error) throw error;
    return (data || []).map(f => ({
      ...f,
      formation_modules: (f.formation_modules || [])
        .sort((a, b) => a.ordre - b.ordre)
        .map(m => ({ ...m, formation_lecons: (m.formation_lecons || []).sort((a, b) => a.ordre - b.ordre) }))
    }));
  },

  async upsertFormation(formation) {
    const { data, error } = await getSupabase()
      .from('formations')
      .upsert(formation).select().single();
    if (error) throw error;
    return data;
  },

  async deleteFormation(id) {
    const { error } = await getSupabase().from('formations').delete().eq('id', id);
    if (error) throw error;
  },

  async upsertFormationModule(module) {
    const { data, error } = await getSupabase()
      .from('formation_modules')
      .upsert(module).select().single();
    if (error) throw error;
    return data;
  },

  async deleteFormationModule(id) {
    const { error } = await getSupabase().from('formation_modules').delete().eq('id', id);
    if (error) throw error;
  },

  async upsertFormationLecon(lecon) {
    const { data, error } = await getSupabase()
      .from('formation_lecons')
      .upsert(lecon).select().single();
    if (error) throw error;
    return data;
  },

  async deleteFormationLecon(id) {
    const { error } = await getSupabase().from('formation_lecons').delete().eq('id', id);
    if (error) throw error;
  },

  // Toutes les attributions, quel que soit le coach qui a attribué
  async getFormationAssignations() {
    let { data, error } = await getSupabase()
      .from('formation_assignations')
      .select('client_id, formation_id, unlock_offset');
    if (error) { // compat sans la colonne
      ({ data } = await getSupabase().from('formation_assignations')
        .select('client_id, formation_id'));
    }
    return data || [];
  },

  async assignFormation(clientId, formationId, coachId, unlockOffset = 0) {
    const row = { client_id: clientId, formation_id: formationId, coach_id: coachId, unlock_offset: unlockOffset };
    let { error } = await getSupabase()
      .from('formation_assignations')
      .upsert(row, { onConflict: 'client_id,formation_id' });
    // Compat si la colonne unlock_offset n'existe pas encore
    if (error) {
      delete row.unlock_offset;
      ({ error } = await getSupabase().from('formation_assignations')
        .upsert(row, { onConflict: 'client_id,formation_id' }));
    }
    if (error) throw error;
  },

  async setFormationOffset(clientId, formationId, unlockOffset) {
    const { error } = await getSupabase()
      .from('formation_assignations')
      .update({ unlock_offset: unlockOffset })
      .eq('client_id', clientId).eq('formation_id', formationId);
    if (error) throw error;
  },

  async unassignFormation(clientId, formationId) {
    const { error } = await getSupabase()
      .from('formation_assignations')
      .delete()
      .eq('client_id', clientId)
      .eq('formation_id', formationId);
    if (error) throw error;
  },

  async getClientFormation(clientId) {
    // Un client peut avoir plusieurs formations assignées → on prend la plus récente
    const { data } = await getSupabase()
      .from('formation_assignations')
      .select('formation_id, assigned_at, unlock_offset, formations(*, formation_modules(*, formation_lecons(*)))')
      .eq('client_id', clientId)
      .order('assigned_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data || !data.formations) return null;
    const f = data.formations;
    return {
      ...f,
      assigned_at: data.assigned_at,
      unlock_offset: data.unlock_offset || 0,
      formation_modules: (f.formation_modules || [])
        .sort((a, b) => a.ordre - b.ordre)
        .map(m => ({ ...m, formation_lecons: (m.formation_lecons || []).sort((a, b) => a.ordre - b.ordre) }))
    };
  },

  async getFormationProgression(clientId) {
    const { data } = await getSupabase()
      .from('formation_progression')
      .select('lecon_id, completed_at')
      .eq('client_id', clientId);
    return data || [];
  },

  async toggleLeconComplete(clientId, leconId, done) {
    const sb = getSupabase();
    if (done) {
      await sb.from('formation_progression')
        .upsert({ client_id: clientId, lecon_id: leconId }, { onConflict: 'client_id,lecon_id' });
    } else {
      await sb.from('formation_progression')
        .delete().eq('client_id', clientId).eq('lecon_id', leconId);
    }
  },

  async getClientFormationProgressions(clientIds) {
    if (!clientIds?.length) return {};
    const { data } = await getSupabase()
      .from('formation_progression')
      .select('client_id, lecon_id')
      .in('client_id', clientIds);
    const result = {};
    for (const r of (data || [])) {
      if (!result[r.client_id]) result[r.client_id] = [];
      result[r.client_id].push(r.lecon_id);
    }
    return result;
  }
};

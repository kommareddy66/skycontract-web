const SUPABASE_LIB = ['https:/', 'cdn.jsdelivr.net', 'npm', '@supabase', 'supabase-js@2', '+esm'].join('/');
const { createClient } = await import(SUPABASE_LIB);

const SUPABASE_URL = ['https:/', 'twulqmeovfqhnzcrouvs.supabase.co'].join('/');
const SUPABASE_KEY = 'sb_publishable_amPB8TB-sa8tjt1aTcf9iQ_5JGrWxob';


const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
let currentUser = null;
let currentPilot = null;
let gameRules = {};

// Wake up Render Combat Server automatically while pilot is in Hangar
fetch(['https:/', 'skycontract-server.onrender.com', 'health'].join('/')).catch(() => {});

async function checkSession() {
  try {
    const { data: { session }, error } = await sb.auth.getSession();
    if (error) throw error;
    if (session) await initDashboard(session.user);
  } catch (error) {
    console.error('Session check failed:', error);
    const message = document.getElementById('auth-msg');
    if (message) message.innerText = 'Could not restore your session. Please sign in again.';
  }
}
checkSession();

async function login() {
  const email = document.getElementById('email').value.trim();
  const password = document.getElementById('password').value;
  const message = document.getElementById('auth-msg');
  const button = document.querySelector('#auth-screen button[onclick="window.login()"]');
  if (!email || !password) {
    message.innerText = 'Enter your pilot email and password.';
    return;
  }
  message.innerText = 'Signing in...';
  if (button) button.disabled = true;
  try {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await initDashboard(data.user);
  } catch (error) {
    console.error('Pilot sign-in failed:', error);
    message.innerText = error?.message || 'Sign-in failed. Check your connection and try again.';
  } finally {
    if (button) button.disabled = false;
  }
}

window.login = login;

async function signup() {
  const email = document.getElementById('email').value;
  const password = document.getElementById('password').value;
  const { data, error } = await sb.auth.signUp({ email, password });
  if (error) return (document.getElementById('auth-msg').innerText = error.message);
  document.getElementById('auth-msg').innerText = 'Account created! Signing in...';
  if (data.user) initDashboard(data.user);
}

async function logout() {
  await sb.auth.signOut();
  location.reload();
}

async function initDashboard(user) {
  currentUser = user;
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');
  document.getElementById('user-hud').classList.remove('hidden');
  await refreshAllData();
}

async function refreshAllData() {
  const { data: rules } = await sb.from('game_config_rules').select('*');
  gameRules = {};
  (rules || []).forEach(r => (gameRules[r.rule_key] = r.rule_value));

  const walletEnforced = gameRules.wallet_enforcement_enabled === true;
  document.getElementById('free-mode-badge').innerText = walletEnforced
    ? 'LIVE ECONOMY ACTIVE (CREDITS REQUIRED)'
    : 'FREE LAUNCH EVENT ACTIVE (0 CR COST)';

  const { data: pilot } = await sb.from('pilots').select('*').eq('user_id', currentUser.id).single();
  const { data: wallet } = await sb.from('wallets').select('*').eq('user_id', currentUser.id).single();
  currentPilot = pilot;

  document.getElementById('hud-callsign').innerText = pilot.callsign;
  document.getElementById('hud-license').innerText = `LICENSE: ${pilot.license_tier} | ${pilot.role}`;
  document.getElementById('hud-wallet').innerText = `${wallet?.balance_cr ?? 0} CR`;

  if (pilot.role === 'ADMIN' || pilot.role === 'SUPER_ADMIN') {
    document.getElementById('nav-admin-btn').classList.remove('hidden');
    document.getElementById('tab-admin').classList.remove('hidden');
    renderAdminRules(rules || []);
  }

  const { data: items } = await sb.from('items_catalog').select('*').order('item_code');
  renderCatalog(items || [], walletEnforced);

  const { data: hangar } = await sb
    .from('pilot_hangar_inventory')
    .select('*, items_catalog(name, category)')
    .eq('user_id', currentUser.id)
    .order('acquired_at', { ascending: false });
  renderHangar(hangar || []);

  const { data: ops } = await sb.from('critical_operations').select('*');
  renderOperations(ops || []);
}

function renderCatalog(items, walletEnforced) {
  const grid = document.getElementById('catalog-grid');
  grid.innerHTML = items.map(item => `
    <div class="card">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span class="badge">#${item.item_code}</span>
          <span style="font-size:10px;text-transform:uppercase;font-weight:700;color:#94a3b8;">${item.category}</span>
        </div>
        <h3 style="margin:4px 0;">${item.name}</h3>
        <p style="font-size:12px;color:#94a3b8;margin-bottom:10px;">Req: ${item.required_license} | Source: ${item.source_reference || 'Verified'}</p>
        <pre>${JSON.stringify(item.specs, null, 1)}</pre>
      </div>
      <button class="btn-cyan" style="width:100%;" onclick="acquireItem('${item.item_code}')">
        ${walletEnforced ? `Acquire (${item.cost_cr} CR)` : `Acquire Free (Reg: ${item.cost_cr} CR)`}
      </button>
    </div>
  `).join('');
}

async function acquireItem(itemCode) {
  const { error } = await sb.rpc('acquire_hangar_item', {
    p_user_id: currentUser.id,
    p_item_code: itemCode
  });
  if (error) return alert('Error: ' + error.message);
  alert(`Unit #${itemCode} added to your Serialized Hangar!`);
  await refreshAllData();
}

function renderHangar(hangar) {
  const grid = document.getElementById('hangar-grid');
  if (!hangar.length) {
    grid.innerHTML = '<p style="font-size:13px;color:#94a3b8;">Your hangar is empty. Acquire a jet or DRDO Ghatak (#4099) from the Armory.</p>';
    return;
  }
  grid.innerHTML = hangar.map(unit => {
    const isDestroyed = unit.status === 'DESTROYED';
    return `
      <div class="card ${isDestroyed ? 'destroyed' : ''}" style="${isDestroyed ? '' : 'border-color:#10b981;'}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span class="badge">#${unit.item_code}</span>
          <span class="badge ${isDestroyed ? 'red' : 'green'}">
            ${isDestroyed ? 'DESTROYED — UNAVAILABLE' : unit.status}
          </span>
        </div>
        <h3 style="margin:4px 0;">${unit.items_catalog?.name || unit.item_code}</h3>
        <p style="font-size:12px;color:#94a3b8;margin-bottom:12px;">Fuel Loaded: ${unit.fuel_kg} kg</p>
        ${isDestroyed
          ? `<p style="font-size:12px;color:#fb7185;font-weight:600;margin:0;">Lost in Action. Repurchase in Armory to deploy a new unit.</p>`
          : `<button class="btn-red" style="width:100%;font-size:12px;" onclick="simulateDestroy('${unit.instance_id}')">
              Test Combat Loss / Code Bhairav Sacrifice
            </button>`
        }
      </div>
    `;
  }).join('');
}

async function simulateDestroy(instanceId) {
  await sb.rpc('mark_item_destroyed', { p_instance_id: instanceId });
  alert('Unit destroyed in action! It is now permanently locked as UNAVAILABLE in your Hangar.');
  await refreshAllData();
}

function renderOperations(ops) {
  const starterSlot = document.getElementById('starter-mission-slot');
  starterSlot.innerHTML = currentPilot.free_starter_mission_used
    ? `<span class="badge">Free Starter Mission Claimed</span>`
    : `<button class="btn-green" onclick="alert('Launching Free Preconfigured Starter Sortie with Dynamic Seed!')">Launch Free Starter Mission</button>`;

  const grid = document.getElementById('ops-grid');
  grid.innerHTML = ops.map(op => {
    const uniqueSeed = 'SEED-' + Math.random().toString(36).substring(2, 8).toUpperCase();
    return `
      <div class="card">
        <div style="display:flex;justify-content:space-between;font-size:12px;color:#fbbf24;font-weight:700;margin-bottom:4px;">
          <span>${op.reward_multiplier}x REWARD</span>
          <span>${Math.round(op.duration_sec / 60)} MIN</span>
        </div>
        <h3 style="margin:4px 0;">${op.title}</h3>
        <p style="font-size:12px;color:#94a3b8;margin-bottom:10px;">${op.description}</p>
        <div style="font-size:11px;font-family:monospace;color:#22d3ee;margin-bottom:12px;">Next Dynamic Seed: ${uniqueSeed}</div>
        <button class="btn-cyan" style="width:100%;" onclick="alert('Mission initialized with ${uniqueSeed}! Enemy radar & swarm positions randomized.')">
          Deploy Sortie (${op.base_reward_cr} CR Base)
        </button>
      </div>
    `;
  }).join('');
}

function renderAdminRules(rules) {
  const list = document.getElementById('admin-rules-list');
  list.innerHTML = rules.map(r => `
    <div class="rule-row">
      <div>
        <div style="font-size:12px;font-family:monospace;font-weight:700;color:#67e8f9;">${r.rule_key}</div>
        <div style="font-size:11px;color:#94a3b8;">${r.description || ''}</div>
      </div>
      <div style="display:flex;align-items:center;gap:6px;">
        <input id="rule-${r.rule_key}" type="text" value='${JSON.stringify(r.rule_value)}' style="width:90px;margin:0;text-align:right;font-family:monospace;" />
        <button class="btn-red" style="padding:8px 12px;" onclick="saveRule('${r.rule_key}')">Save</button>
      </div>
    </div>
  `).join('');
}

async function saveRule(key) {
  const rawVal = document.getElementById(`rule-${key}`).value;
  try {
    const parsed = JSON.parse(rawVal);
    const { error } = await sb.from('game_config_rules').update({ rule_value: parsed, updated_at: new Date() }).eq('rule_key', key);
    if (error) throw error;
    alert(`Live rule "${key}" updated!`);
    await refreshAllData();
  } catch (e) {
    alert('Invalid JSON value (use true, false, or a number): ' + e.message);
  }
}

async function adminAddItem() {
  const payload = {
    item_code: document.getElementById('new-code').value.trim(),
    name: document.getElementById('new-name').value.trim(),
    category: document.getElementById('new-cat').value,
    required_license: document.getElementById('new-lic').value,
    cost_cr: parseInt(document.getElementById('new-cost').value || '0', 10),
    source_reference: document.getElementById('new-source').value.trim(),
    specs: JSON.parse(document.getElementById('new-specs').value),
    status: 'ACTIVE'
  };
  const { error } = await sb.from('items_catalog').insert(payload);
  if (error) return alert('Error adding item: ' + error.message);
  alert(`Item #${payload.item_code} (${payload.name}) published live!`);
  await refreshAllData();
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
  document.getElementById(`view-${tabName}`).classList.remove('hidden');
}

window.login = login;
window.signup = signup;
window.logout = logout;
window.switchTab = switchTab;
window.acquireItem = acquireItem;
window.simulateDestroy = simulateDestroy;
window.saveRule = saveRule;
window.adminAddItem = adminAddItem;



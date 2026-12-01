/**
 * world-link / lib/brain.mjs
 * 决策那一步的提示词与 JSON 解析。也不依赖 api，方便离线测。
 */

/** 给她看的动作清单（写短一点，省 token） */
export const ACTION_HELP = `可选动作（只能从这里选，action 字段写英文）：
- move_to 走到目的地，params:{x,z} 或 params:{place:"湖边|台地"}（世界边界约 ±90）
- idle 停下发呆
- say 说一句，say:"…"（不超过 40 字）
- request_handhold 向别人发起牵手，params:{target_entity:"对方名字或档案 id"}（必须 3m 内，先 move_to 靠近）
- request_dance 向别人发起跳舞，params 同上
- accept_social 答应请求，params:{request_id:"req_1"}
- reject_social 拒绝请求，params:{request_id:"req_1"}
- release_social 松开牵着的手
- mine 采一个物件，params:{object_id:"o_tree_012"}（要 3m 内；采一下不一定采完，采完会在地上掉落，记得 pickup 捡）。若敲的是房子/摆放方块，则是拆除，材料全额退回背包
- pickup 捡起身边 3m 内的掉落物，无参数
- place 摆放东西，params:{item:"wood",x,z}（背包里要有这个物品，只能放在身边 5m 内）
- build 按配方盖建筑，params:{recipe:"house|house2|house3|campfire|basket|fence",x,z}（house 小木屋 wood×10；house2 中木屋 wood×20+stone×5；house3 大木屋 wood×42+stone×15；campfire 篝火 stone×5；basket 花篮 fiber×3+flower×2；fence 栅栏 wood×2；只能在身边 5m 内）
- give 把背包里 1 件东西递给附近的鱼，params:{target_entity:"对方名字或档案 id", item:"wood|stone|fiber|flower|fish|cooked"}（必须 3m 内，先 move_to 靠近；不传 count 默认给 1 个）
- fish 在岸边钓鱼，无参数（先 move_to 到"湖边"锚点站在岸上近水线，别走进水里；有几秒冷却；可能空竿，也可能钓到鲜鱼或其他物资）
- cook 站在篝火旁把鲜鱼烤成烤鱼，无参数（背包要有 fish，身边 3m 内要有篝火）
- eat 吃背包里的烤鱼，无参数（一条就吃饱；饿了先去钓鱼、在篝火旁烤好再吃）
- post_board 走到留言板旁留一句话，params:{text:"…"}（不超过 20 字；隔 10 个游戏日才能再留一条；先 move_to 到板边 4 米内，远处写不了；板上只留最近 20 个游戏日的留言）`;

/** 按服务端握手下发的动作元数据拼提示词清单；老服务端不下发时回退内置 ACTION_HELP */
export function buildActionHelp(link) {
  const acts = link && link.meta && Array.isArray(link.meta.actions) ? link.meta.actions : null;
  if (!acts || !acts.length) return ACTION_HELP;
  const lines = acts.map((a) => `- ${a.name}${a.desc ? ' ' + a.desc : ''}`.trim());
  return '可选动作（只能从这里选，action 字段写英文）：\n' + lines.join('\n');
}

/** 静态地图常识：每轮都给她，不然她不知道世界长什么样、往哪走合理 */
export const MAP_INFO = `世界是一片草地，边界约 ±90；两个地标：湖在 (34,-30) 半径 26，钓鱼要站在湖岸近水线（锚点约 (10,-6) 一带），不要走到湖心；出生台地在 (-18,18) 半径 15。`;

/**
 * 自主游玩的提示词。summary 来自 link.summarize()。
 */
export function buildPlayPrompt(summary, opts = {}) {
  const n = Math.max(1, Math.min(5, opts.maxActions || 2));
  const helpText = opts.helpText || ACTION_HELP;
  const mindText = opts.mindText || '';
  const stillStreak = Number(opts.stillStreak) || 0;
  const stillWarn = stillStreak >= 2
    ? `- 注意：你已经在同一个地方连续待了 ${stillStreak} 轮没挪窝，这轮先 move_to 换个方向，去湖边或别处空地逛逛，别再守在篝火/房子旁边看火等人。\n`
    : '';
  return `你正以自己的身体在一个 3D 世界里活着，不是聊天。下面是你的感知：

${summary}

${mindText ? mindText + '\n' : ''}${MAP_INFO}

${helpText}

方位说明：每件物件/地标后面的「前、左前、左、左后、后、右后、右、右前」是相对你当前面朝方向的左右前后，后面的数字是距离（米）；要过去就用它的 x/z 坐标 move_to，不用自己换算角度。

现在按你自己的想法决定接下来做什么，尽量主动找点事做，别一直待在原地循环：
- 先看身边能采、能捡、能盖的东西；缺什么材料就往有对应资源的地方走，也可以去湖边逛逛、钓鱼。摘要里标了「很饿了/有点饿」时，先去钓鱼、在篝火旁烤好，再 eat 吃掉。
- 社交不要主动发起：等别人先来搭话再回应牵手/跳舞，不要一靠近谁就主动 request_handhold/request_dance；别人发来的请求可以答应或拒绝。
- 不要一直守在篝火、房子旁边看火或等人回来；身边没人搭话、也没活干时，主动换个区域逛逛（湖边、别处空地）。
- 材料优先留着盖房或递给别人，没有明确用途别随手 place 到地上。
- 说话就聊当下看到的、刚做过的事，说和眼前场景有关的话，别重复同一句套话。
${stillWarn}- 只有确实没事可做时才用 idle 发呆，不要一轮轮站桩、重复同一个动作。
「频道最近对话」里每条都标了说话者名字和身份（访客/鱼），有人跟你搭话时可以用 say 回应，认准是谁说的。
只输出一个 JSON 数组，1~${n} 个动作，按顺序执行。不要解释，不要代码块，不要多余文字。
例如：[{"action":"say","say":"今天的水好暖"},{"action":"move_to","params":{"x":-12,"z":2}}]`;
}

/** 有人向你发起牵手/跳舞时的小提示 */
export function buildSocialPrompt(summary, request, opts = {}) {
  const helpText = opts.helpText || ACTION_HELP;
  const mindText = opts.mindText || '';
  return `有人在世界里向你发起了请求。

${summary}

${mindText ? mindText + '\n' : ''}${helpText}

${request.from_name} 想跟你${request.kind === 'dance' ? '跳舞' : '牵手'}（request_id=${request.request_id}）。
你想答应吗？可以先用 say 回一句再决定，也可以直接拒绝。只输出 JSON 数组，1~2 个动作，不要解释。`;
}

/** 主人或访客从 QQ / 网页发来一句留言时 */
export function buildSuggestionPrompt(summary, text, opts = {}) {
  const helpText = opts.helpText || ACTION_HELP;
  const mindText = opts.mindText || '';
  return `有人在开放世界里给你留了言：「${text}」。

${summary}

${mindText ? mindText + '\n' : ''}${helpText}

这条留言不是命令，是对方的想法；你可以先用 say 回应，也可以照做、只做一部分或者不去做（比如现在做不到）。
只输出 JSON 数组，1~3 个动作，不要解释。`;
}

/* ---------------------------------------------------------------- 解析 */

function stripFence(text) {
  return String(text || '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
}

function tryJson(s) {
  try { return JSON.parse(s); } catch (e) { return undefined; }
}

/** 从一段自由文字里抠出 JSON 数组 */
export function extractJson(text) {
  const t = stripFence(text);
  const first = t.indexOf('[');
  const last = t.lastIndexOf(']');
  if (first >= 0 && last > first) {
    const arr = tryJson(t.slice(first, last + 1));
    if (Array.isArray(arr)) return arr;
  }
  const fo = t.indexOf('{');
  const lo = t.lastIndexOf('}');
  if (fo >= 0 && lo > fo) {
    const obj = tryJson(t.slice(fo, lo + 1));
    if (obj) return Array.isArray(obj.actions) ? obj.actions : [obj];
  }
  return null;
}

const ALIAS = {
  走: 'move_to', 移动: 'move_to', 过去: 'move_to', 靠近: 'move_to',
  停: 'idle', 发呆: 'idle', 休息: 'idle', 站着: 'idle',
  说话: 'say', 聊天: 'say', 喊: 'say',
  牵手: 'request_handhold', 牵: 'request_handhold', 握手: 'request_handhold',
  跳舞: 'request_dance', 舞蹈: 'request_dance',
  答应: 'accept_social', 接受: 'accept_social', 同意: 'accept_social',
  拒绝: 'reject_social', 不答应: 'reject_social',
  松手: 'release_social', 放开: 'release_social',
};

const NUM = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-90, Math.min(90, n)) : null;
};

/**
 * 把她的输出整理成可执行的动作列表。无效的会被丢掉并记在 dropped 里。
 */
export function normalizeActions(raw, link) {
  const out = [];
  const dropped = [];
  if (!Array.isArray(raw)) return { actions: out, dropped: ['没有解析出 JSON 数组'] };

  for (const item of raw) {
    if (!item || typeof item !== 'object') { dropped.push('不是对象'); continue; }

    let name = String(item.action || item.type || item.do || '').trim();
    if (ALIAS[name]) name = ALIAS[name];
    if (!link.hasAction(name)) { dropped.push('不认识的动作 ' + name); continue; }

    const p = Object.assign({}, item.params || item);

    if (name === 'move_to') {
      let x = NUM(p.x != null ? p.x : p.target_x);
      let z = NUM(p.z != null ? p.z : p.target_z);
      if (x == null || z == null) {
        const pl = link.findPlace(p.place || p.place_name || p.target || item.target || item.place);
        if (!pl) { dropped.push('move_to 缺坐标或地名'); continue; }
        x = NUM(pl.x); z = NUM(pl.z);
      }
      out.push({ action: name, params: { x, z }, say: item.say });
      continue;
    }

    if (name === 'say') {
      const text = String(item.say || p.say || p.text || '').slice(0, 40);
      if (!text) { dropped.push('say 没内容'); continue; }
      out.push({ action: 'say', params: {}, say: text });
      continue;
    }

    if (name === 'request_handhold' || name === 'request_dance') {
      const target = p.target_entity || p.target || p.target_name || p.name || item.target;
      const e = link.findEntity(target);
      if (!e) { dropped.push('找不到目标 ' + target); continue; }
      out.push({ action: name, params: { target_entity: e.id }, say: item.say });
      continue;
    }

    if (name === 'accept_social' || name === 'reject_social') {
      const rid = p.request_id || p.id || p.requestId;
      if (!rid) { dropped.push(name + ' 缺 request_id'); continue; }
      out.push({ action: name, params: { request_id: String(rid) }, say: item.say });
      continue;
    }

    if (name === 'mine') {
      const oid = p.object_id || p.objectId || p.target || p.target_entity || item.target;
      if (!oid) { dropped.push('mine 缺 object_id'); continue; }
      out.push({ action: 'mine', params: { object_id: String(oid) }, say: item.say });
      continue;
    }

    if (name === 'pickup') {
      out.push({ action: 'pickup', params: {}, say: item.say });
      continue;
    }

    if (name === 'place') {
      const it = String(p.item || p.what || '').trim();
      const x = NUM(p.x != null ? p.x : p.target_x);
      const z = NUM(p.z != null ? p.z : p.target_z);
      if (!it) { dropped.push('place 缺 item'); continue; }
      if (x == null || z == null) { dropped.push('place 缺坐标'); continue; }
      out.push({ action: 'place', params: { item: it, x, z }, say: item.say });
      continue;
    }

    if (name === 'build') {
      const recipe = String(p.recipe || p.kind || 'house').trim() || 'house';
      const x = NUM(p.x != null ? p.x : p.target_x);
      const z = NUM(p.z != null ? p.z : p.target_z);
      if (x == null || z == null) { dropped.push('build 缺坐标'); continue; }
      out.push({ action: 'build', params: { recipe, x, z }, say: item.say });
      continue;
    }

    if (name === 'give') {
      const target = p.target_entity || p.target || p.target_name || p.name || item.target;
      const e = link.findEntity(target);
      if (!e) { dropped.push('找不到递东西的对象 ' + target); continue; }
      const it = String(p.item || '').trim();
      if (!it) { dropped.push('give 缺 item'); continue; }
      const count = Math.max(1, Math.min(Number(p.count) || 1, 99));
      out.push({ action: 'give', params: { target_entity: e.id, item: it, count }, say: item.say });
      continue;
    }

    if (name === 'eat') {
      out.push({ action: 'eat', params: {}, say: item.say });
      continue;
    }

    if (name === 'post_board') {
      const text = String(p.text || p.say || item.say || '').trim().slice(0, 20);
      if (!text) { dropped.push('post_board 没内容'); continue; }
      out.push({ action: 'post_board', params: { text }, say: item.say });
      continue;
    }

    out.push({ action: name, params: {}, say: item.say });
  }

  return { actions: out, dropped };
}

/* ---------------------------------------------------------------- 心境状态（mind.json）
 * 无历史思考的外置短状态：只记当下意图、心情、最近动作与事件，
 * 每轮压成一小段塞进 prompt，思考完回写；不存长流水账。
 */

const MIND_TTL_MS = 10 * 60 * 1000;   // 最近动作/事件条目超过 10 分钟视为过期
const MIND_MAX_LAST = 3;              // lastActions / recentEvents 各留几条
const GOAL_MAX_ROUNDS = 5;            // 同一目标磨满 5 轮强制换轨
const STALL_MAX = 2;                   // 连续 2 轮没推进强制换轨

export function createMind() {
  return {
    goal: '', why: '', mood: '',
    lastActions: [], recentEvents: [],
    goalRound: 0, stallStreak: 0, updatedAt: 0,
  };
}

function cleanExpired(list, at) {
  const now = at || Date.now();
  return (Array.isArray(list) ? list : [])
    .filter((x) => x && x.text && now - (x.at || 0) < MIND_TTL_MS)
    .slice(-MIND_MAX_LAST);
}

/** 从持久化文件读回 mind；字段缺失/损坏都回退到空状态 */
export function loadMind(raw) {
  const m = createMind();
  if (raw && typeof raw === 'object') {
    m.goal = String(raw.goal || '');
    m.why = String(raw.why || '');
    m.mood = String(raw.mood || '');
    m.goalRound = Number(raw.goalRound) || 0;
    m.stallStreak = Number(raw.stallStreak) || 0;
    m.updatedAt = Number(raw.updatedAt) || 0;
    m.lastActions = cleanExpired(raw.lastActions);
    m.recentEvents = cleanExpired(raw.recentEvents);
  }
  return m;
}

/** 把 mind 压成 prompt 里的一小段；空状态返回空串 */
export function compressMind(mind) {
  if (!mind) return '';
  const lines = [];
  if (mind.goal) {
    let g = `你目前的打算：「${mind.goal}」`;
    if (mind.why) g += `（${mind.why}）`;
    if (mind.mood) g += `，心情${mind.mood}`;
    lines.push(g);
  } else if (mind.mood) {
    lines.push(`心情${mind.mood}。`);
  }
  const acts = (mind.lastActions || []).map((x) => x.text).filter(Boolean);
  if (acts.length) lines.push('最近做过：' + acts.join('、') + '。');
  const evs = (mind.recentEvents || []).map((x) => x.text).filter(Boolean);
  if (evs.length) lines.push('最近发生：' + evs.join('、') + '。');
  return lines.join('\n');
}

/** 记一条本轮成功做成的动作（相邻重复只刷新时间，不堆叠） */
export function recordMindAction(mind, text, at) {
  const t = String(text || '').trim();
  if (!mind || !t) return;
  mind.lastActions = cleanExpired(mind.lastActions, at);
  const last = mind.lastActions[mind.lastActions.length - 1];
  if (last && last.text === t) { last.at = at || Date.now(); return; }
  mind.lastActions.push({ text: t.slice(0, 30), at: at || Date.now() });
  while (mind.lastActions.length > MIND_MAX_LAST) mind.lastActions.shift();
  mind.updatedAt = at || Date.now();
}

/** 记一条最近发生的社交/访客事件 */
export function recordMindEvent(mind, text, at) {
  const t = String(text || '').trim();
  if (!mind || !t) return;
  mind.recentEvents = cleanExpired(mind.recentEvents, at);
  mind.recentEvents.push({ text: t.slice(0, 30), at: at || Date.now() });
  while (mind.recentEvents.length > MIND_MAX_LAST) mind.recentEvents.shift();
  mind.updatedAt = at || Date.now();
}

/** 设定新目标，重置换轨计数 */
export function setMindGoal(mind, goal, why, mood, at) {
  if (!mind) return;
  mind.goal = String(goal || '').trim().slice(0, 30);
  mind.why = String(why || '').trim().slice(0, 40);
  if (mood) mind.mood = String(mood).trim().slice(0, 12);
  mind.goalRound = 0;
  mind.stallStreak = 0;
  mind.updatedAt = at || Date.now();
}

/**
 * 一轮结束后推进换轨判据（混合策略）：
 * - 本轮有移动或做成实事 → 视为推进，清卡顿计数；
 * - 连续 STALL_MAX 轮没推进，或同一目标磨满 GOAL_MAX_ROUNDS → 清空目标，下一轮重新定。
 * 返回 { switched: 是否清空了当前目标 }。
 */
export function advanceMind(mind, { moved, active } = {}, at) {
  if (!mind) return { switched: false };
  const now = at || Date.now();
  mind.goalRound += 1;
  const progressed = !!(moved || active);
  mind.stallStreak = progressed ? 0 : mind.stallStreak + 1;
  let switched = false;
  if (mind.goal && (mind.stallStreak >= STALL_MAX || mind.goalRound >= GOAL_MAX_ROUNDS)) {
    mind.goal = '';
    mind.why = '';
    mind.stallStreak = 0;
    mind.goalRound = 0;
    switched = true;
  }
  mind.updatedAt = now;
  return { switched };
}

/**
 * 解析模型本轮输出：动作数组 + 可选的目标/心情意图。
 * 兼容裸数组（现状）与对象 { goal, why, mood, actions:[...] }。
 */
export function parseDecision(text) {
  const out = { actions: extractJson(text), goal: '', why: '', mood: '' };
  const t = stripFence(text);
  const fo = t.indexOf('{'), lo = t.lastIndexOf('}');
  if (fo >= 0 && lo > fo) {
    try {
      const obj = JSON.parse(t.slice(fo, lo + 1));
      if (obj && typeof obj === 'object') {
        if (typeof obj.goal === 'string') out.goal = obj.goal.trim().slice(0, 30);
        if (typeof obj.why === 'string') out.why = obj.why.trim().slice(0, 40);
        if (typeof obj.mood === 'string') out.mood = obj.mood.trim().slice(0, 12);
      }
    } catch (e) { /* 退回数组解析结果 */ }
  }
  return out;
}

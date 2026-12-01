// world-link / lib/brain.mjs 离线自测。
// 覆盖决策提示词构造与模型输出的 JSON 解析、动作归一化；不联网。

import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  buildPlayPrompt, buildSocialPrompt, buildSuggestionPrompt, buildActionHelp,
  extractJson, normalizeActions, ACTION_HELP,
  createMind, loadMind, compressMind, recordMindAction, recordMindEvent,
  setMindGoal, advanceMind, parseDecision,
} from '../lib/brain.mjs'
import { WorldLink } from '../lib/link.mjs'

// 空感知的 link：findEntity 一律找不到；findPlace 走别名固定点。
function makeLink() {
  return new WorldLink({ url: 'ws://127.0.0.1:1', profileId: 'bot_01', nickname: '鲸小鱼' })
}

test('extractJson：裸数组、对象包 actions、代码块围栏、前后噪音都能抠出来', () => {
  assert.deepEqual(extractJson('[{"action":"idle"}]'), [{ action: 'idle' }])
  assert.deepEqual(extractJson('{"actions":[{"action":"say","say":"嗨"}]}'), [{ action: 'say', say: '嗨' }])
  assert.deepEqual(extractJson('```json\n[{"action":"idle"}]\n```'), [{ action: 'idle' }])
  assert.deepEqual(extractJson('我想这样做：[{"action":"idle"}] 就这样。'), [{ action: 'idle' }])
  // 单对象（没包数组）也收进动作列表
  assert.deepEqual(extractJson('{"action":"idle"}'), [{ action: 'idle' }])
})

test('extractJson：坏 JSON / 没有括号返回 null', () => {
  assert.equal(extractJson('今天天气不错'), null)
  assert.equal(extractJson('[{"action":'), null)
  assert.equal(extractJson(null), null)
})

test('normalizeActions：中文别名映射成英文动作，坐标钳到 ±90', () => {
  const link = makeLink()
  const { actions, dropped } = normalizeActions([{ action: '走', params: { x: 1000, z: -200 } }], link)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].action, 'move_to')
  assert.deepEqual(actions[0].params, { x: 90, z: -90 })
  assert.equal(dropped.length, 0)
})

test('normalizeActions：move_to 给地名时走 link.findPlace 解析到锚点坐标', () => {
  const link = makeLink()
  const { actions } = normalizeActions([{ action: 'move_to', params: { place: '湖边' } }], link)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].params.x, 10)
  assert.equal(actions[0].params.z, -6)
})

test('normalizeActions：say 截断到 40 字；空内容进 dropped', () => {
  const link = makeLink()
  const long = '一'.repeat(60)
  const { actions } = normalizeActions([{ action: 'say', say: long }], link)
  assert.equal(actions[0].say.length, 40)

  const bad = normalizeActions([{ action: 'say', say: '' }], link)
  assert.equal(bad.actions.length, 0)
  assert.match(bad.dropped[0], /say 没内容/)
})

test('normalizeActions：社交动作按名字找目标，找不到进 dropped', () => {
  const link = makeLink()
  const miss = normalizeActions([{ action: 'request_handhold', params: { target_entity: '不存在的鱼' } }], link)
  assert.equal(miss.actions.length, 0)
  assert.match(miss.dropped[0], /找不到目标/)
})

test('normalizeActions：答应/拒绝请求缺 request_id 进 dropped', () => {
  const link = makeLink()
  const miss = normalizeActions([{ action: 'accept_social' }], link)
  assert.equal(miss.actions.length, 0)
  assert.match(miss.dropped[0], /request_id/)

  const ok = normalizeActions([{ action: 'reject_social', params: { request_id: 'req_3' } }], link)
  assert.equal(ok.actions[0].params.request_id, 'req_3')
})

test('normalizeActions：mine 缺 object_id 进 dropped', () => {
  const link = makeLink()
  const miss = normalizeActions([{ action: 'mine' }], link)
  assert.equal(miss.actions.length, 0)
  assert.match(miss.dropped[0], /object_id/)
})

test('normalizeActions：give 缺物品进 dropped；数量钳在 1~99', () => {
  const link = makeLink()
  // 先在感知里放一个目标，好把缺 item 与数量钳制分支走到
  link.perception = { entities: [{ id: 'bot_02', name: '鲸二' }] }

  const miss = normalizeActions([{ action: 'give', params: { target_entity: '鲸二' } }], link)
  assert.equal(miss.actions.length, 0)
  assert.match(miss.dropped[0], /give 缺 item/)

  const big = normalizeActions([{ action: 'give', params: { target_entity: '鲸二', item: 'wood', count: 200 } }], link)
  assert.equal(big.actions[0].params.count, 99)
  const zero = normalizeActions([{ action: 'give', params: { target_entity: '鲸二', item: 'wood', count: 0 } }], link)
  assert.equal(zero.actions[0].params.count, 1)
})

test('normalizeActions：eat 无参数直接收进动作列表', () => {
  const link = makeLink()
  const { actions } = normalizeActions([{ action: 'eat' }], link)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].action, 'eat')
  assert.deepEqual(actions[0].params, {})
})

test('normalizeActions：post_board 留言收进 params.text', () => {
  const link = makeLink()
  const { actions } = normalizeActions([{ action: 'post_board', params: { text: '今天湖边风很舒服' } }], link)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].action, 'post_board')
  assert.equal(actions[0].params.text, '今天湖边风很舒服')
})

test('normalizeActions：post_board 空内容进 dropped；超长截到 20 字', () => {
  const link = makeLink()
  const empty = normalizeActions([{ action: 'post_board', params: { text: '' } }], link)
  assert.equal(empty.actions.length, 0)
  assert.match(empty.dropped[0], /post_board 没内容/)

  const long = '一二三四五六七八九十一二三四五六七八九十一二三四五六七' // 25 字
  const { actions } = normalizeActions([{ action: 'post_board', params: { text: long } }], link)
  assert.equal(actions.length, 1)
  assert.equal(actions[0].params.text.length, 20)
})

test('normalizeActions：不认识的动作进 dropped，非数组输入给兜底提示', () => {
  const link = makeLink()
  const unknown = normalizeActions([{ action: 'fly' }], link)
  assert.equal(unknown.actions.length, 0)
  assert.match(unknown.dropped[0], /不认识的动作/)

  const none = normalizeActions('不是数组', link)
  assert.equal(none.actions.length, 0)
  assert.match(none.dropped[0], /没有解析出 JSON 数组/)
})

test('buildPlayPrompt：带感知摘要、动作清单和动作数量上限', () => {
  const p = buildPlayPrompt('摘要内容', { maxActions: 3 })
  assert.match(p, /摘要内容/)
  assert.ok(p.includes(ACTION_HELP))
  assert.match(p, /1~3 个动作/)
})

test('buildPlayPrompt：连续没挪窝才提示出去逛逛', () => {
  const quiet = buildPlayPrompt('摘要', { stillStreak: 1 })
  assert.doesNotMatch(quiet, /没挪窝/)
  const stuck = buildPlayPrompt('摘要', { stillStreak: 3 })
  assert.match(stuck, /没挪窝/)
  assert.match(stuck, /3 轮/)
})

test('buildSocialPrompt：牵手与跳舞措辞区分开', () => {
  const hand = buildSocialPrompt('摘要', { kind: 'handhold', from_name: '鲸二', request_id: 'req_1' })
  const dance = buildSocialPrompt('摘要', { kind: 'dance', from_name: '鲸二', request_id: 'req_2' })
  assert.match(hand, /想跟你牵手/)
  assert.match(dance, /想跟你跳舞/)
  assert.match(hand, /req_1/)
})

test('buildSuggestionPrompt：带上留言原文', () => {
  const p = buildSuggestionPrompt('摘要', '去湖边走走')
  assert.match(p, /去湖边走走/)
  assert.match(p, /不是命令/)
})

test('buildActionHelp：无元数据回退内置清单；有元数据拼下发动作说明', () => {
  const link = makeLink()
  assert.equal(buildActionHelp(link), ACTION_HELP)

  link.meta = { actions: [{ name: 'wave', desc: '挥挥手，params:{to:"对方名字"}' }] }
  const help = buildActionHelp(link)
  assert.match(help, /wave/)
  assert.match(help, /挥挥手/)
  assert.doesNotMatch(help, /move_to/)
})

/* ---------------- mind 外置状态 ---------------- */

test('loadMind：空/损坏输入回退空状态；过期条目被清掉', () => {
  const empty = loadMind(null)
  assert.deepEqual(empty.lastActions, [])
  assert.equal(empty.goal, '')

  const now = Date.now()
  const old = now - 11 * 60 * 1000
  const m = loadMind({
    goal: '去台地', why: '湖边采完了', mood: '好奇',
    lastActions: [{ text: '老动作', at: old }, { text: '新动作', at: now }],
    recentEvents: [{ text: '老事件', at: old }],
  })
  assert.equal(m.goal, '去台地')
  assert.deepEqual(m.lastActions.map((x) => x.text), ['新动作'])
  assert.deepEqual(m.recentEvents, [])
})

test('compressMind：拼出打算/心情/最近动作/事件；空状态返回空串', () => {
  assert.equal(compressMind(createMind()), '')
  const m = loadMind({
    goal: '去台地看看', why: '湖边花采完了', mood: '好奇',
    lastActions: [{ text: '采花×3', at: Date.now() }],
    recentEvents: [{ text: '鲸小鱼打了招呼', at: Date.now() }],
  })
  const text = compressMind(m)
  assert.match(text, /去台地看看/)
  assert.match(text, /湖边花采完了/)
  assert.match(text, /心情好奇/)
  assert.match(text, /采花×3/)
  assert.match(text, /鲸小鱼打了招呼/)
})

test('recordMindAction：最多留 3 条，相邻重复只刷新时间不堆叠', () => {
  const m = createMind()
  const now = Date.now()
  recordMindAction(m, '采花', now)
  recordMindAction(m, '采花', now + 1000)
  recordMindAction(m, '钓鱼', now + 2000)
  recordMindAction(m, '烤鱼', now + 3000)
  recordMindAction(m, '吃饭', now + 4000)
  assert.equal(m.lastActions.length, 3)
  assert.deepEqual(m.lastActions.map((x) => x.text), ['钓鱼', '烤鱼', '吃饭'])
})

test('recordMindEvent：事件同样最多留 3 条', () => {
  const m = createMind()
  for (let i = 1; i <= 5; i++) recordMindEvent(m, '事件' + i, Date.now() + i)
  assert.equal(m.recentEvents.length, 3)
  assert.deepEqual(m.recentEvents.map((x) => x.text), ['事件3', '事件4', '事件5'])
})

test('advanceMind：有推进清卡顿；连续 2 轮没推进清空目标', () => {
  const m = createMind()
  setMindGoal(m, '去台地', '湖边采完了', '好奇')
  // 第一轮有移动 → 不卡
  advanceMind(m, { moved: true, active: true })
  assert.equal(m.goal, '去台地')
  // 两轮都没推进 → 清空目标
  advanceMind(m, { moved: false, active: false })
  const r = advanceMind(m, { moved: false, active: false })
  assert.equal(r.switched, true)
  assert.equal(m.goal, '')
})

test('advanceMind：同一目标磨满 5 轮也强制换轨', () => {
  const m = createMind()
  setMindGoal(m, '守在篝火旁', '等人')
  let last
  for (let i = 0; i < 5; i++) last = advanceMind(m, { moved: true, active: true })
  assert.equal(last.switched, true)
  assert.equal(m.goal, '')
})

test('parseDecision：裸数组只出动作；对象带出 goal/why/mood', () => {
  const arr = parseDecision('[{"action":"idle"}]')
  assert.deepEqual(arr.actions, [{ action: 'idle' }])
  assert.equal(arr.goal, '')

  const obj = parseDecision('{"goal":"去台地","why":"湖边采完","mood":"好奇","actions":[{"action":"move_to","params":{"x":-18,"z":18}}]}')
  assert.equal(obj.goal, '去台地')
  assert.equal(obj.why, '湖边采完')
  assert.equal(obj.mood, '好奇')
  assert.equal(obj.actions.length, 1)
})

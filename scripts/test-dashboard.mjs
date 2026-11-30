import assert from 'node:assert/strict'
import { demoSuggestions, playableNames, runDemo } from '../docs/utils/demo-commands.ts'

export async function checkDashboardCommands(baseURL) {
  async function post(route, body, expectedStatus = 200) {
    const response = await fetch(new URL(`/api/discord/slash-command/${route}`, baseURL), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    })
    assert.equal(response.status, expectedStatus, await response.clone().text())
    return response.json()
  }
  const run = (name, options = {}) => post('test', { name, options })
  const suggest = (command, option, value, options) => post('autocomplete', { command, option, value, options })

  const samples = {
    ping: [{}],
    add: [{ a: '-2', b: '3.5' }],
    reverse: [{ input: 'Nuxt!' }],
    greet: ['formal', 'casual', 'enthusiastic'].map(style => ({ name: 'Ada', style })),
  }
  assert.deepEqual(Object.keys(samples).sort(), [...playableNames].sort())
  for (const [name, cases] of Object.entries(samples)) {
    for (const options of cases) {
      const expected = runDemo({ name, options })
      const actual = await run(name, options)
      assert.equal(actual.ok, true, actual.error)
      assert.deepEqual(actual.replies, [{ content: expected.response, ephemeral: expected.ephemeral ?? false }])
    }
  }
  assert.deepEqual(await suggest('greet', 'name', 'A'), demoSuggestions('greet', 'name', 'A'))
  const localized = await post('autocomplete', { command: 'greet', option: 'name', value: 'ア', locale: 'ja' })
  assert.deepEqual(localized, [{ name: 'アリス', value: 'Alice' }])
  const replies = await Promise.all(['ja', 'en-US', 'de'].map(locale => post('test', { name: 'greet', locale, options: { style: 'formal', name: 'Alice' } })))
  assert.deepEqual(replies.map(result => result.response), ['Aliceさん、こんにちは。', 'Good day, Alice.', 'Good day, Alice.'])
  for (const [route, args] of [['test', { name: 'greet' }], ['autocomplete', { command: 'greet', option: 'name' }]]) {
    const error = await post(route, { ...args, locale: 'banana' }, 400)
    assert.equal(error.statusMessage, 'Invalid Discord locale.')
  }
  assert.deepEqual(await suggest('group nested search', 'query', 'Ne'), [{ name: 'Ne result', value: 'Ne' }])
  assert.deepEqual(await suggest('group nested search', 'query', 'Ne', { category: 'books', detailed: 'true' }), [{ name: 'Ne books (en-US)', value: 'Ne' }])
  const failed = await post('autocomplete', { command: 'group nested search', option: 'query', value: 'Ne', options: { detailed: 'invalid' } }, 422)
  assert.equal(failed.statusMessage, 'Unable to load command suggestions.')

  for (const [commandGuildId, label, value] of [[null, 'Global option', 'global'], ['100000000000000123', 'Server option', 'server']]) {
    const choices = await post('autocomplete', { command: 'scoped', commandGuildId, option: 'query', value: '' })
    assert.deepEqual(choices, [{ name: label, value }])
    const result = await post('test', { name: 'scoped', commandGuildId, options: { query: choices[0].value } })
    assert.equal(result.response, `${value} ${value}`)
  }

  const denied = await run('owner')
  assert.equal(denied.ok, false)
  assert.match(denied.error, /owner/i)
  const counter = await run('counter')
  assert.equal(counter.ok, true, counter.error)
  assert.equal(counter.response, 'Count: 0')
  assert.match(counter.notices.join(' '), /controls.*Discord/)
  for (const [name, options, expected] of [
    ['feedback', {}, /modal.*Discord/i],
    ['userinfo', { user: 'someone' }, /Discord user/i],
  ]) {
    const actual = await run(name, options)
    assert.equal(actual.ok, false)
    assert.match(actual.error, expected)
  }
  const deferred = await run('deferred')
  assert.equal(deferred.ok, true, deferred.error)
  assert.deepEqual(deferred.replies, [{ content: 'Private result', ephemeral: true }])
  const sequence = await run('sequence')
  assert.deepEqual(sequence.replies, [
    { content: 'First', ephemeral: false },
    { content: 'Private follow-up', ephemeral: true },
  ])
}

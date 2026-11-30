export default defineDiscordI18n({
  fallbackLocale: 'en',
  messages: {
    'en': {
      greet: { formal: 'Good day, {name}.', casual: 'Hey {name}!', enthusiastic: 'HELLO THERE {upperName}!!! 🎉' },
      people: { Alice: 'Alice', Bob: 'Bob', Charlie: 'Charlie', Dave: 'Dave', Eve: 'Eve' },
    },
    'ja': {
      greet: { formal: '{name}さん、こんにちは。', casual: 'やあ、{name}！', enthusiastic: '{name}さん、ようこそ！🎉' },
      people: { Alice: 'アリス', Bob: 'ボブ', Charlie: 'チャーリー', Dave: 'デイブ', Eve: 'イブ' },
    },
    'zh-CN': {
      greet: { formal: '{name}，您好。', casual: '嗨，{name}！', enthusiastic: '欢迎你，{name}！🎉' },
      people: { Alice: '爱丽丝', Bob: '鲍勃', Charlie: '查理', Dave: '戴夫', Eve: '伊芙' },
    },
  },
})

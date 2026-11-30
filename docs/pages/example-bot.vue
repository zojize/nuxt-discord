<script setup lang="ts">
import catalog from '#build/example-bot.json'
import CommandCard from '../../src/runtime/client/components/CommandCard'

useSeoMeta({ title: 'Example bot command reference | Nuxt Discord', description: 'Browse the slash commands, arguments and context menus generated from the example Discord bot.' })
</script>

<template>
  <article>
    <h1 class="text-3xl leading-tight font-semibold tracking-tight text-highlighted sm:text-4xl">
      Example bot command reference
    </h1>
    <p class="mt-3 max-w-prose leading-7 text-toned">
      Generated from the example bot’s TypeScript files. Browse its {{ catalog.commands.length }} slash commands and {{ catalog.menus.length }} context menus, or <NuxtLink class="text-toned underline underline-offset-4 hover:text-highlighted" to="/playground">try a command in the browser playground</NuxtLink>.
    </p>
    <nav aria-label="Example slash commands" class="not-prose my-6 flex flex-wrap gap-2">
      <a v-for="cmd in catalog.commands" :key="cmd.name" :href="`#${cmd.name.replaceAll(' ', '-')}`" class="rounded border border-default px-2 py-1 font-mono text-sm hover:bg-elevated">/{{ cmd.name }}</a>
    </nav>
    <div class="not-prose space-y-3">
      <CommandCard v-for="cmd in catalog.commands" :key="cmd.name" :command="cmd" :anchor="cmd.name.replaceAll(' ', '-')">
        <template #footer>
          <a class="text-sm wrap-anywhere text-toned underline underline-offset-4 hover:text-highlighted" :href="`https://github.com/zojize/nuxt-discord/blob/${catalog.revision}/playground/${cmd.source}`">{{ cmd.source }}</a>
        </template>
      </CommandCard>
    </div>
    <section v-if="catalog.menus.length" class="border-t border-default py-6">
      <h2 class="text-xl font-semibold text-highlighted">
        Context menus
      </h2>
      <ul class="mt-3 list-disc space-y-1 pl-5">
        <li v-for="menu in catalog.menus" :key="menu.name">
          Right-click a {{ menu.type }} and choose <strong>{{ menu.name }}</strong> under Apps.
        </li>
      </ul>
    </section>
  </article>
</template>

<style src="../../src/runtime/client/reference.css"></style>

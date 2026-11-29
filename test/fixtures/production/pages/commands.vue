<script setup lang="ts">
const { data } = await useDiscordCommandReference()
</script>

<template>
  <main>
    <DiscordCommandReference v-if="data" :catalog="data" title="Available commands">
      <template #command-footer="{ command }">
        <a :href="`/help/${command.name}`">About {{ command.name }}</a>
      </template>
    </DiscordCommandReference>
  </main>
</template>

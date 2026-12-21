<script setup lang="ts">
import { calculate } from '../pricing/price'
</script>

<template>
  <span>{{ calculate(3) }}</span>
</template>

<template>
  <div class="home-page">
    <div class="home-head">
      <h1 class="home-title">大模型问答</h1>
      <p class="home-sub">OpenRouter / Requesty 免费模型，多选并排对比。密钥仅在服务端，回答仅供参考。</p>
    </div>
    <LlmChatTool />
  </div>
</template>

<script setup>
import LlmChatTool from '../../components/tools/LlmChatTool.vue'
</script>

<style scoped>
.home-page { padding: 4px 0 24px; }
.home-head { margin-bottom: 16px; border-bottom: 2px solid #1d70b8; padding-bottom: 12px; }
.home-title { font-size: 24px; line-height: 1.3; font-weight: 700; color: #0b0c0c; margin: 0 0 6px; }
.home-sub { font-size: 14px; line-height: 1.6; color: #505a5f; margin: 0; }
</style>

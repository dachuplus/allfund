<template>
  <div class="ed-page">
    <header class="ed-header">
      <h1 class="ed-title">{{ isEdit ? '编辑文章' : '写文章' }}</h1>
      <button class="ed-cancel" @click="goBack">取消</button>
    </header>

    <div v-if="!canManageContent" class="ed-noauth">无访问权限</div>

    <template v-else>
      <div class="ed-disclaimer">
        合规提示：内容须为独立性研究，建议避免「保本 / 稳赚 / 必涨 / 推荐买入 / 代客理财」等表述。
      </div>

      <!-- 本地草稿恢复提示：检测到未发布的本地草稿时显示 -->
      <div v-if="draftFound" class="ed-draft-restore">
        <div class="ed-draft-restore-text">
          <strong>发现未保存的本地草稿</strong>（{{ draftTimeText }}，正文约 {{ draftWordCount }} 字）。是否恢复到编辑器？
        </div>
        <div class="ed-draft-restore-ops">
          <button type="button" class="ed-draft-btn ed-draft-btn--restore" @click="restoreDraft">恢复草稿</button>
          <button type="button" class="ed-draft-btn" @click="discardDraft">丢弃</button>
        </div>
      </div>

      <div class="ed-form">
        <div class="ed-autosave-bar">
          <span :class="['ed-autosave-flag', 'ed-autosave-flag--' + autoSaveState]"></span>
          <span>{{ autoSaveText }}</span>
        </div>
        <label class="ed-field">
          <span class="ed-label">标题 *</span>
          <input v-model="form.title" class="ed-input" maxlength="200" placeholder="文章标题" />
        </label>

        <label class="ed-field">
          <span class="ed-label">摘要</span>
          <input v-model="form.summary" class="ed-input" placeholder="一句话摘要（可选）" />
        </label>

        <label class="ed-field">
          <span class="ed-label">标签（逗号或空格分隔）</span>
          <input v-model="form.tagsRaw" class="ed-input" placeholder="如：基金研究, 方法论" />
        </label>

        <label class="ed-field">
          <span class="ed-label">分类</span>
          <select v-model="form.category" class="ed-input">
            <option v-for="opt in categoryOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </label>

        <label class="ed-field">
          <span class="ed-label">封面图 URL</span>
          <div class="ed-cover-row">
            <input v-model="form.cover_image" class="ed-input" placeholder="https://..." />
            <button v-if="lastUploadedUrl" class="ed-useimg" @click="form.cover_image = lastUploadedUrl">用刚上传图片</button>
          </div>
        </label>

        <div class="ed-field">
          <span class="ed-label">正文（Markdown）*</span>
          <div class="ed-toolbar">
            <div class="ed-tool-group" @mousedown.prevent>
              <button class="ed-tool" type="button" title="粗体" :class="{ active: activeFormats.bold }" @click="applyWrap('**','**','粗体文字')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h8a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/><path d="M6 12h9a4 4 0 0 1 4 4 4 4 0 0 1-4 4H6z"/></svg></button>
              <button class="ed-tool" type="button" title="斜体" :class="{ active: activeFormats.italic }" @click="applyWrap('*','*','斜体文字')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="4" x2="10" y2="4"/><line x1="14" y1="20" x2="5" y2="20"/><line x1="15" y1="4" x2="9" y2="20"/></svg></button>
              <button class="ed-tool" type="button" title="链接" @click="applyWrap('[', '](https://)', '链接文字')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg></button>
              <button class="ed-tool" type="button" title="图片" @click="insertImage"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg></button>
            </div>
            <div class="ed-tool-group" @mousedown.prevent>
              <button class="ed-tool" type="button" title="标题" :class="{ active: activeFormats.h2 }" @click="applyLinePrefix('## ')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M17 12a3 3 0 1 0 0-6v6z"/></svg></button>
              <button class="ed-tool" type="button" title="子标题" :class="{ active: activeFormats.h3 }" @click="applyLinePrefix('### ')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M17 13a2 2 0 1 0 0-4v4z"/></svg></button>
              <button class="ed-tool" type="button" title="引用" :class="{ active: activeFormats.quote }" @click="applyLinePrefix('> ')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V21z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-.75 4v3z"/></svg></button>
              <button class="ed-tool" type="button" title="无序列表" :class="{ active: activeFormats.ul }" @click="applyLinePrefix('- ')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1.5" fill="currentColor" stroke="none"/><circle cx="4" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="4" cy="18" r="1.5" fill="currentColor" stroke="none"/></svg></button>
              <button class="ed-tool" type="button" title="有序列表" :class="{ active: activeFormats.ol }" @click="applyLinePrefix('1. ')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><text x="3" y="7.5" font-size="8" fill="currentColor" stroke="none">1</text><text x="3" y="13.5" font-size="8" fill="currentColor" stroke="none">2</text><text x="3" y="19.5" font-size="8" fill="currentColor" stroke="none">3</text></svg></button>
              <button class="ed-tool" type="button" title="分割线" @click="applyBlock('---')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="3" y1="12" x2="21" y2="12"/></svg></button>
              <button class="ed-tool" type="button" title="代码块" @click="applyCodeBlock"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg></button>
            </div>
            <div class="ed-tool-group" @mousedown.prevent>
              <span class="ed-tool-label">对齐</span>
              <button class="ed-tool" type="button" title="左对齐" :class="{ active: activeFormats.justifyLeft }" @click="applyAlign('left')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg></button>
              <button class="ed-tool" type="button" title="居中" :class="{ active: activeFormats.justifyCenter }" @click="applyAlign('center')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg></button>
              <button class="ed-tool" type="button" title="右对齐" :class="{ active: activeFormats.justifyRight }" @click="applyAlign('right')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/></svg></button>
              <button class="ed-tool" type="button" title="两端对齐" :class="{ active: activeFormats.justifyFull }" @click="applyAlign('justify')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg></button>
            </div>
            <div class="ed-tool-group">
              <span class="ed-tool-label">字号</span>
              <select class="ed-select" @change="applyFontSize($event.target.value); $event.target.value=''">
                <option value="">默认</option>
                <option value="14px">14</option>
                <option value="15px">15</option>
                <option value="16px">16</option>
                <option value="17px">17</option>
                <option value="18px">18</option>
                <option value="20px">20</option>
                <option value="22px">22</option>
                <option value="24px">24</option>
              </select>
            </div>
            <div class="ed-tool-group">
              <span class="ed-tool-label">行间距</span>
              <select class="ed-select" @change="applyLineHeight($event.target.value); $event.target.value=''">
                <option value="">默认</option>
                <option value="1.2">1.2</option>
                <option value="1.4">1.4</option>
                <option value="1.6">1.6</option>
                <option value="1.75">1.75</option>
                <option value="1.8">1.8</option>
                <option value="2.0">2.0</option>
              </select>
            </div>
            <div class="ed-tool-group">
              <span class="ed-tool-label">段后距</span>
              <select class="ed-select" @change="applyParaSpacing($event.target.value); $event.target.value=''">
                <option value="">默认</option>
                <option value="12px">12</option>
                <option value="16px">16</option>
                <option value="20px">20</option>
                <option value="24px">24</option>
                <option value="28px">28</option>
                <option value="32px">32</option>
              </select>
            </div>
            <div class="ed-tool-group" @mousedown.prevent>
              <button class="ed-tool" type="button" title="格式刷：先把光标放到带格式的文字上，点此按钮，再选中目标文字即可套用格式（Esc 取消）"
                :class="{ active: !!brush }" @click="toggleFormatBrush">格式刷</button>
              <button class="ed-tool" type="button" title="清除格式：选中文字只清选中部分；未选中则清整篇" @click="clearFormatting">清除格式</button>
            </div>
            <div class="ed-tool-group ed-tool-group--mode">
              <button class="ed-tool ed-tool--mode" type="button" :class="{active: editMode==='wysiwyg'}" @click="switchMode('wysiwyg')">所见即所得</button>
              <button class="ed-tool ed-tool--mode" type="button" :class="{active: editMode==='source'}" @click="switchMode('source')">源码</button>
            </div>
            <input ref="fileInput" type="file" accept="image/*" style="display:none" @change="onFileChange" />
          </div>

          <div v-if="brush" class="ed-brush-tip">格式刷已开启：请在正文中选中要套用格式的文字，松开鼠标即生效（按 Esc 取消）</div>
          <div class="ed-word-count ed-word-count--top">正文：<strong>{{ contentWordCount }}</strong> 字</div>
          <div class="ed-editor-wrap">
            <div v-show="editMode==='wysiwyg'" ref="wysiwyg" class="ed-wysiwyg" contenteditable="true" spellcheck="false"
              data-placeholder="在这里直接写文章。粘贴表格会显示成真正的表格，可直接改单元格；点「源码」可查看 Markdown。"
              @input="onWysiwygInput" @paste="onWysiwygPaste"
              @keyup="onEditorKeyUp" @mouseup="onEditorMouseUp" @focus="syncActiveFormats"></div>
            <textarea v-show="editMode==='source'" ref="textarea" v-model="form.content" class="ed-textarea"
              placeholder="Markdown 源码：# 标题、**粗体**、*斜体*、`代码`、``` 代码块、> 引用、- 列表、[链接](url)、![图片](url)。"
              @mousedown="onTextareaMouseDown"
              @mouseup="onTextareaResizeEnd"
              @touchend="onTextareaResizeEnd"
              @keyup="syncActiveFormats" @click="syncActiveFormats"
              @paste="onPaste"></textarea>
          </div>
          <div class="ed-word-count ed-word-count--bottom">正文：<strong>{{ contentWordCount }}</strong> 字</div>

          <p class="ed-hint">提示：正文默认所见即所得，粘贴表格会直接显示成表格、可直接改单元格；外来文字格式太乱时，选中后点「清除格式」（不选中则清整篇）。点「源码」可查看或修改 Markdown。</p>
        </div>

        <div v-if="complianceHits.length" class="ed-compliance">
          ⚠ 合规拦截：检测到不合规表述 —— {{ complianceHits.join('、') }}。请修改后重试。
        </div>
        <div v-if="errorMsg" class="ed-error">{{ errorMsg }}</div>

        <div class="ed-schedule">
          <span class="ed-label">发布方式</span>
          <div class="ed-schedule-opts">
            <label class="ed-radio"><input type="radio" value="now" v-model="scheduleMode" /> 立即发布</label>
            <label class="ed-radio"><input type="radio" value="scheduled" v-model="scheduleMode" /> 定时发布</label>
          </div>
          <div v-if="scheduleMode === 'scheduled'" class="ed-schedule-when">
            <input type="datetime-local" v-model="scheduledAt" class="ed-input" />
            <p class="ed-hint">选择未来的日期与时间，到点后系统自动发布（精确到分钟）。</p>
          </div>
        </div>

        <!-- 公众号同步发布 -->
        <div class="ed-wechat">
          <label class="ed-wechat__toggle">
            <input type="checkbox" v-model="wechatEnabled" />
            <span class="ed-label">同步发布到微信公众号</span>
          </label>
          <template v-if="wechatEnabled">
            <div class="ed-wx-accounts">
              <span class="ed-label">发布到</span>
              <div class="ed-wx-account-opts">
                <label class="ed-wx-account">
                  <input type="radio" name="wechat-account" value="changzhou-xiaochu" v-model="wechatAccount" />
                  <span>常州小厨</span>
                </label>
                <label class="ed-wx-account">
                  <input type="radio" name="wechat-account" value="changzhou-dachu" v-model="wechatAccount" />
                  <span>常州大厨</span>
                </label>
                <label class="ed-wx-account">
                  <input type="radio" name="wechat-account" value="custom" v-model="wechatAccount" />
                  <span>自定义</span>
                </label>
              </div>
            </div>
            <div class="ed-ip-box">
              <span class="ed-label">服务器出口 IP（请加入公众号 IP 白名单）</span>
              <span v-if="detectingIp" class="ed-ip-value ed-ip-loading">检测中…</span>
              <span v-else-if="detectedIp" class="ed-ip-value">{{ detectedIp }} <button type="button" class="ed-ip-copy" @click="copyIp">复制</button></span>
              <span v-else class="ed-ip-value ed-ip-err">检测失败，请刷新重试</span>
            </div>
            <template v-if="wechatAccount === 'custom'">
              <label class="ed-field">
                <span class="ed-label">公众号 AppID *</span>
                <input v-model="wechatAppId" class="ed-input" placeholder="wx 开头的 AppID" />
              </label>
              <label class="ed-field">
                <span class="ed-label">公众号 AppSecret *</span>
                <input v-model="wechatAppSecret" type="password" class="ed-input" placeholder="AppSecret（仅本次使用，不存储）" />
              </label>
            </template>
            <div class="ed-wx-params">
              <span class="ed-label">草稿参数（对应微信 draft/add）</span>

              <div class="ed-wx-accounts">
                <span class="ed-label">文章类型 article_type</span>
                <div class="ed-wx-account-opts">
                  <label class="ed-wx-account"><input type="radio" name="wechat-article-type" value="news" v-model="wechatArticleType" /> 图文消息 news</label>
                  <label class="ed-wx-account"><input type="radio" name="wechat-article-type" value="newspic" v-model="wechatArticleType" /> 图片消息 newspic</label>
                </div>
              </div>

              <label class="ed-field">
                <span class="ed-label">微信标题 title（必填，≤32 字；当前 {{ [...(wechatTitle || form.title)].length }}/32，留空用文章标题）</span>
                <input v-model="wechatTitle" class="ed-input" maxlength="32" :placeholder="form.title.slice(0, 32) || '留空则使用文章标题'" />
              </label>
              <label class="ed-field">
                <span class="ed-label">作者署名 author（≤16 字，可修改默认署名）</span>
                <input v-model="wechatAuthor" class="ed-input" maxlength="16" placeholder="留空则不显示作者" />
              </label>

              <template v-if="wechatArticleType === 'news'">
                <label class="ed-field">
                  <span class="ed-label">摘要 digest（≤120 字，留空用文章摘要）</span>
                  <input v-model="wechatDigest" class="ed-input" maxlength="120" placeholder="留空则使用文章摘要" />
                </label>
                <label class="ed-field">
                  <span class="ed-label">原文链接 content_source_url（≤1KB）</span>
                  <input v-model="wechatSourceUrl" class="ed-input" type="url" placeholder="https://..." />
                </label>
                <div class="ed-wx-upload">
                  <span class="ed-label">封面图片 thumb_media_id（永久素材 ID）</span>
                  <div class="ed-wx-upload-row">
                    <input v-model="wechatThumbId" class="ed-input" placeholder="留空用账号默认封面，或上传新封面" />
                    <button type="button" class="ed-wx-btn" :disabled="wechatUploading" @click="triggerWechatUpload('cover')">上传封面</button>
                  </div>
                  <img v-if="wechatCoverUrl" :src="wechatCoverUrl" class="ed-wx-cover" alt="已上传封面" />
                </div>
                <div class="ed-wx-upload">
                  <span class="ed-label">正文图片（上传后自动插入正文，外链会被微信过滤）</span>
                  <button type="button" class="ed-wx-btn" :disabled="wechatUploading" @click="triggerWechatUpload('content')">上传正文图片并插入</button>
                </div>
              </template>

              <div v-else class="ed-wx-upload">
                <span class="ed-label">图片列表 image_info（1–20 张永久 media_id，首张为封面）</span>
                <div class="ed-wx-upload-row">
                  <input v-model="wechatNewImageId" class="ed-input" placeholder="输入永久 media_id 后点添加" />
                  <button type="button" class="ed-wx-btn" @click="addWechatImageId">添加</button>
                  <button type="button" class="ed-wx-btn" :disabled="wechatUploading" @click="triggerWechatUpload('image')">上传图片</button>
                </div>
                <ul v-if="wechatImageList.length" class="ed-wx-imgids">
                  <li v-for="(id, idx) in wechatImageList" :key="id + '_' + idx">
                    <span class="ed-wx-imgid">{{ idx + 1 }}. {{ id }}</span>
                    <button type="button" class="ed-wx-btn ed-wx-btn--sm" :disabled="idx === 0" @click="moveWechatImage(idx, -1)">上移</button>
                    <button type="button" class="ed-wx-btn ed-wx-btn--sm" :disabled="idx === wechatImageList.length - 1" @click="moveWechatImage(idx, 1)">下移</button>
                    <button type="button" class="ed-wx-btn ed-wx-btn--sm" @click="removeWechatImage(idx)">删除</button>
                  </li>
                </ul>
              </div>

              <div class="ed-wx-upload">
                <span class="ed-label">封面裁剪 cover_info（可选，坐标 0–1；news 支持 2.35_1 / 1_1）</span>
                <div class="ed-wx-crop-row">
                  <select v-model="wechatCrop.ratio" class="ed-select">
                    <option value="2.35_1">2.35_1</option>
                    <option value="1_1">1_1</option>
                    <option v-if="wechatArticleType === 'newspic'" value="16_9">16_9</option>
                  </select>
                  <input v-model="wechatCrop.x1" class="ed-input ed-wx-num" type="number" step="0.01" min="0" max="1" placeholder="x1" />
                  <input v-model="wechatCrop.y1" class="ed-input ed-wx-num" type="number" step="0.01" min="0" max="1" placeholder="y1" />
                  <input v-model="wechatCrop.x2" class="ed-input ed-wx-num" type="number" step="0.01" min="0" max="1" placeholder="x2" />
                  <input v-model="wechatCrop.y2" class="ed-input ed-wx-num" type="number" step="0.01" min="0" max="1" placeholder="y2" />
                  <button type="button" class="ed-wx-btn" @click="addWechatCrop">添加裁剪</button>
                </div>
                <div v-if="wechatCrops.length" class="ed-wx-crops">
                  <span v-for="(c, i) in wechatCrops" :key="i" class="ed-wx-crop-item">
                    {{ c.ratio }} ({{ c.x1 }},{{ c.y1 }},{{ c.x2 }},{{ c.y2 }})
                    <button type="button" class="ed-wx-btn ed-wx-btn--sm" @click="wechatCrops.splice(i, 1)">删除</button>
                  </span>
                </div>
              </div>

              <label class="ed-field">
                <span class="ed-label">文末商品 product_key（可选，需公众号已开通带货能力）</span>
                <input v-model="wechatProductKey" class="ed-input" placeholder="留空则不插入商品" />
              </label>

              <div class="ed-wx-opts">
                <label class="ed-wx-opt"><input type="checkbox" v-model="wechatOpenComment" /> 开启留言 need_open_comment</label>
                <label v-if="wechatOpenComment" class="ed-wx-opt"><input type="checkbox" v-model="wechatFansOnlyComment" /> 仅粉丝可评论 only_fans_can_comment</label>
              </div>
              <p v-if="wechatUploadMsg" class="ed-hint">{{ wechatUploadMsg }}</p>
            </div>
            <input ref="wechatFileInput" type="file" accept="image/jpeg,image/png,image/gif,image/bmp" style="display:none" @change="onWechatFileChange" />
            <p class="ed-hint">常州小厨 / 常州大厨为预设公众号，凭据仅在服务端使用、不写入网页；选「自定义」可临时填其他公众号。图文正文需少于 2 万字符且小于 1MB，正文图片请用上方按钮上传；图片消息正文仅支持纯文本。若提示 IP 白名单错误，请将上方 IP 加入公众号后台「IP 白名单」后重试。原创声明与赞赏微信接口不支持，需在公众号后台草稿箱手动开启。</p>
          </template>
        </div>

        <!-- 微信发布结果 -->
        <div v-if="wechatResult" :class="['ed-wechat-result', wechatResult.success ? 'ed-wechat-result--ok' : 'ed-wechat-result--err']">
          {{ wechatResult.success ? '✅ ' + wechatResult.message : '❌ ' + wechatResult.error }}
        </div>

        <div class="ed-actions">
          <button class="ed-btn ed-btn--draft" :disabled="saving" @click="onSave('draft')">
            {{ saving && savingAction === 'draft' ? (uploadProgress ? '上传中 ' + Math.round(uploadProgress.done / uploadProgress.total * 100) + '%' : '保存中...') : '保存草稿' }}
          </button>
          <button class="ed-btn ed-btn--pub" :disabled="saving" @click="onSave('published')">
            {{ saving && savingAction === 'published' ? (uploadProgress ? '上传中 ' + Math.round(uploadProgress.done / uploadProgress.total * 100) + '%' : '发布中...') : (scheduleMode === 'scheduled' ? '定时发布' : (isEdit ? '更新发布' : '发布')) }}
          </button>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuth } from '../../composables/useAuth'
import {
  getArticle, createArticle, updateArticle, uploadArticleImage, checkCompliance,
  markArticleWechatPushed,
} from '../../api/articles'
import { toast } from '../../composables/useToast'
import { renderMarkdown, escapeHtml } from '../../utils/markdown'
import { htmlToMarkdown, sanitizePastedHtml } from '../../utils/htmlToMarkdown'

const { isOwner } = useAuth()
const route = useRoute()
const router = useRouter()
const isEdit = computed(() => !!route.params.id)

// 可管理内容：路由已对所有人开放（无权限墙），但写入/发布仍限管理员，
// 由数据库 RLS 与此处 UI 双重把关，避免任何人随意发布文章。
const canManageContent = computed(() => isOwner.value)
const fileInput = ref(null)
const textarea = ref(null)
const wysiwyg = ref(null)
const editMode = ref('wysiwyg') // 'wysiwyg' | 'source'
// 工具栏当前选区格式状态（粗体/斜体/块级/对齐），用于按钮高亮
const activeFormats = ref({
  bold: false, italic: false, h2: false, h3: false, quote: false,
  ul: false, ol: false,
  justifyLeft: false, justifyCenter: false, justifyRight: false, justifyFull: false,
})
// 格式刷：捕获源格式 → 选中目标文字套用
const brush = ref(null)
const BRUSH_BLOCK_PROPS = ['text-align', 'line-height', 'margin-top', 'margin-bottom']
let syncingWysiwyg = false
let formatSyncRaf = 0
const lastUploadedUrl = ref('')
const complianceHits = ref([])
const errorMsg = ref('')
const saving = ref(false)
const savingAction = ref(null) // 'draft' | 'published' | null
const uploadProgress = ref(null) // { done, total } 或 null
const form = ref({ title: '', summary: '', tagsRaw: '', cover_image: '', content: '', category: 'blog' })
const contentWordCount = computed(() => (form.value.content || '').replace(/\s/g, '').length)

let editorMirror = null
let editorHeightBeforeDrag = null
const manualEditorHeight = ref(null)

function ensureEditorMirror() {
  if (editorMirror) return editorMirror
  editorMirror = document.createElement('textarea')
  editorMirror.setAttribute('readonly', '')
  editorMirror.setAttribute('aria-hidden', 'true')
  editorMirror.tabIndex = -1
  Object.assign(editorMirror.style, {
    position: 'fixed',
    left: '-9999px',
    top: '0',
    visibility: 'hidden',
    pointerEvents: 'none',
    overflow: 'hidden',
  })
  document.body.appendChild(editorMirror)
  return editorMirror
}

function resizeTextarea() {
  const ta = textarea.value
  if (!ta || editMode.value !== 'source') return
  const mirror = ensureEditorMirror()
  const cs = getComputedStyle(ta)
  const paddingX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)
  const borderY = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth)
  const contentWidth = Math.max(ta.clientWidth - paddingX, 1)
  mirror.style.boxSizing = 'content-box'
  mirror.style.width = contentWidth + 'px'
  mirror.style.fontFamily = cs.fontFamily
  mirror.style.fontSize = cs.fontSize
  mirror.style.fontWeight = cs.fontWeight
  mirror.style.fontStyle = cs.fontStyle
  mirror.style.lineHeight = cs.lineHeight
  mirror.style.letterSpacing = cs.letterSpacing
  mirror.style.tabSize = cs.tabSize
  mirror.style.padding = cs.padding
  mirror.style.border = 'none'
  mirror.style.whiteSpace = 'pre-wrap'
  mirror.style.wordWrap = 'break-word'
  mirror.value = ta.value || ''
  const needed = Math.max(mirror.scrollHeight + borderY, 320)
  const current = ta.offsetHeight

  if (manualEditorHeight.value && needed <= current) {
    if (ta.style.height !== manualEditorHeight.value) ta.style.height = manualEditorHeight.value
    return
  }
  if (Math.abs(needed - current) < 2) return

  const start = ta.selectionStart
  const end = ta.selectionEnd
  const scrollTop = ta.scrollTop
  ta.style.height = needed + 'px'
  ta.scrollTop = scrollTop
  if (start != null && end != null) ta.setSelectionRange(start, end)
  if (manualEditorHeight.value) manualEditorHeight.value = needed + 'px'
}

function onTextareaMouseDown() {
  editorHeightBeforeDrag = textarea.value ? textarea.value.offsetHeight : null
}

function onTextareaResizeEnd() {
  const ta = textarea.value
  if (!ta || editorHeightBeforeDrag == null) return
  const current = ta.offsetHeight
  if (current !== editorHeightBeforeDrag) manualEditorHeight.value = current + 'px'
  editorHeightBeforeDrag = null
}

/* ---- 所见即所得编辑区：Markdown → HTML 渲染；HTML → Markdown 回写 ---- */
function syncWysiwygFromMarkdown() {
  const el = wysiwyg.value
  if (!el || syncingWysiwyg) return
  syncingWysiwyg = true
  el.innerHTML = renderMarkdown(form.value.content || '') || ''
  syncingWysiwyg = false
  syncActiveFormats()
}

/** 根据当前光标/选区同步工具栏按钮高亮（粗体、斜体、块级、对齐） */
function syncActiveFormats() {
  const f = activeFormats.value
  for (const k in f) f[k] = false
  if (editMode.value !== 'wysiwyg' || !wysiwyg.value) return
  const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
  if (!sel || !sel.rangeCount || !sel.anchorNode || !wysiwyg.value.contains(sel.anchorNode)) return
  const state = (cmd) => {
    try { return document.queryCommandState(cmd) } catch (_) { return false }
  }
  f.bold = state('bold')
  f.italic = state('italic')
  f.ul = state('insertUnorderedList')
  f.ol = state('insertOrderedList')
  f.justifyLeft = state('justifyLeft')
  f.justifyCenter = state('justifyCenter')
  f.justifyRight = state('justifyRight')
  f.justifyFull = state('justifyFull')
  let node = sel.anchorNode
  while (node && node !== wysiwyg.value) {
    if (node.nodeType === 1) {
      const tag = (node.nodeName || '').toUpperCase()
      if (tag === 'H2') { f.h2 = true; break }
      if (tag === 'H3') { f.h3 = true; break }
      if (tag === 'BLOCKQUOTE') { f.quote = true; break }
    }
    node = node.parentNode
  }
}

function onDocumentSelectionChange() {
  if (formatSyncRaf) return
  formatSyncRaf = requestAnimationFrame(() => {
    formatSyncRaf = 0
    syncActiveFormats()
  })
}

function onWysiwygInput() {
  if (syncingWysiwyg || !wysiwyg.value) return
  form.value.content = htmlToMarkdown(wysiwyg.value.innerHTML)
  syncActiveFormats()
}

function switchMode(next) {
  if (next === editMode.value) return
  brush.value = null
  if (next === 'source') {
    onWysiwygInput()
    editMode.value = next
    syncActiveFormats()
    nextTick(resizeTextarea)
  } else {
    editMode.value = next
    nextTick(syncWysiwygFromMarkdown)
  }
}

function focusWysiwyg() {
  if (wysiwyg.value) wysiwyg.value.focus()
}

function execRich(cmd, value) {
  if (!wysiwyg.value) return
  focusWysiwyg()
  try { document.execCommand(cmd, false, value) } catch (_) { /* 老浏览器不支持时忽略 */ }
  onWysiwygInput()
}

function insertRichHtml(html) {
  if (!wysiwyg.value) return
  focusWysiwyg()
  try {
    document.execCommand('insertHTML', false, html)
  } catch (_) {
    wysiwyg.value.innerHTML += html
  }
  nextTick(() => {
    onWysiwygInput()
    syncWysiwygFromMarkdown()
    placeCaretAtEnd()
  })
}

function placeCaretAtEnd() {
  const el = wysiwyg.value
  if (!el) return
  try {
    const range = document.createRange()
    range.selectNodeContents(el)
    range.collapse(false)
    const sel = window.getSelection()
    sel.removeAllRanges()
    sel.addRange(range)
  } catch (_) { /* 选区 API 受限时忽略 */ }
}

function currentBlockElement() {
  const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
  let node = sel && sel.anchorNode
  while (node && node !== wysiwyg.value) {
    if (node.nodeType === 1 && /^(P|DIV|H[1-4]|BLOCKQUOTE|LI)$/.test(node.nodeName || '')) return node
    node = node.parentNode
  }
  return null
}

function applyRichBlockStyle(prop, value) {
  const el = currentBlockElement()
  const cssProp = prop === 'line-height' ? 'lineHeight' : 'marginBottom'
  if (el) {
    el.style[cssProp] = value
    onWysiwygInput()
    return
  }
  insertRichHtml('<div style="' + prop + ':' + value + '">文字</div>')
}

function insertPastedHtml(clean) {
  if (!wysiwyg.value) return
  focusWysiwyg()
  try {
    document.execCommand('insertHTML', false, clean)
  } catch (_) {
    wysiwyg.value.innerHTML += clean
  }
  nextTick(() => {
    form.value.content = htmlToMarkdown(wysiwyg.value.innerHTML)
    syncWysiwygFromMarkdown()
    placeCaretAtEnd()
  })
}

/** 纯文本转编辑器 HTML：空行分段，单换行软换行；避免网页 HTML 把一句话拆成多个 <p> */
function plainTextToEditorHtml(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((p) => '<p>' + escapeHtml(p).replace(/\n/g, '<br>') + '</p>')
    .join('')
}

function onWysiwygPaste(e) {
  const cd = e.clipboardData
  const html = cd ? cd.getData('text/html') : ''
  const plain = cd ? cd.getData('text/plain') : ''
  if (!html) return // 纯文本交给浏览器默认粘贴
  e.preventDefault()
  // 表格保留 HTML 结构；普通文字优先用纯文本，绕开网页把整句拆成多个块导致的怪换行
  if (plain && !/<table[\s>]/i.test(html)) {
    insertPastedHtml(plainTextToEditorHtml(plain))
    return
  }
  insertPastedHtml(sanitizePastedHtml(html))
}

function normalizePlainText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function plainTextFragment(text) {
  const frag = document.createDocumentFragment()
  const lines = normalizePlainText(text).split('\n')
  lines.forEach((line, i) => {
    if (i) frag.appendChild(document.createElement('br'))
    if (line) frag.appendChild(document.createTextNode(line))
  })
  return frag
}

function stripMarkdownFormatting(md) {
  let s = String(md || '').replace(/\r\n?/g, '\n')
  // 容器与块级标记：只去掉标记，保留文字内容（表格语法原样保留）
  s = s.replace(/^:::\s*(?:left|center|right|justify)\s*$/gm, '')
  s = s.replace(/^:::\s*style\s+.*$/gm, '')
  s = s.replace(/^:::\s*$/gm, '')
  s = s.replace(/^```.*$/gm, '')
  s = s.replace(/^(#{1,4})\s+/gm, '')
  s = s.replace(/^>\s?/gm, '')
  s = s.replace(/^\s*[-*+]\s+/gm, '')
  s = s.replace(/^\s*\d+\.\s+/gm, '')
  // 行内标记：链接/图片保留文字，粗斜体/行内代码/字号标记去掉壳
  s = s.replace(/\[\[fs:[^\]]+\]\]([\s\S]*?)\[\[\/fs\]\]/g, '$1')
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  s = s.replace(/\*\*([^*]+)\*\*/g, '$1')
  s = s.replace(/__([^_]+)__/g, '$1')
  s = s.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1$2')
  s = s.replace(/(^|[^_])_([^_]+)_(?!_)/g, '$1$2')
  s = s.replace(/`([^`]+)`/g, '$1')
  return normalizePlainText(s)
}

/** 从当前光标/选区捕获源格式：粗体、斜体、字号、段落样式 */
function captureBrushStyle() {
  const el = wysiwyg.value
  const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
  if (!el || !sel || !sel.rangeCount || !sel.anchorNode || !el.contains(sel.anchorNode)) return null
  let node = sel.anchorNode
  if (node.nodeType === 3) node = node.parentNode
  let bold = false
  let italic = false
  let fontSize = ''
  let blockEl = null
  while (node && node !== el) {
    if (node.nodeType === 1) {
      const tag = (node.nodeName || '').toUpperCase()
      if (/^(P|DIV|H[1-4]|BLOCKQUOTE|LI)$/.test(tag) && !blockEl) blockEl = node
      if (tag === 'STRONG' || tag === 'B') bold = true
      if (tag === 'EM' || tag === 'I') italic = true
      const fs = node.style && node.style.fontSize ? String(node.style.fontSize) : ''
      if (fs) fontSize = fs
    }
    node = node.parentNode
  }
  try {
    if (document.queryCommandState('bold')) bold = true
    if (document.queryCommandState('italic')) italic = true
  } catch (_) { /* 忽略不支持的浏览器 */ }
  let blockStyle = ''
  if (blockEl && blockEl.style) {
    blockStyle = BRUSH_BLOCK_PROPS
      .map((k) => {
        const v = blockEl.style.getPropertyValue(k)
        return v ? k + ':' + v : ''
      })
      .filter(Boolean)
      .join(';')
  }
  if (!bold && !italic && !fontSize && !blockStyle) return null
  return { bold, italic, fontSize, blockStyle }
}

function toggleFormatBrush() {
  if (brush.value) { brush.value = null; return }
  if (editMode.value !== 'wysiwyg') {
    toast('格式刷请在「所见即所得」模式下使用', 'info')
    return
  }
  const style = captureBrushStyle()
  if (!style) {
    toast('请先把光标放到带格式的文字上，再点格式刷', 'info')
    return
  }
  brush.value = style
  toast('格式刷已开启：选中要套用格式的文字', 'info')
}

function applyFormatBrush() {
  const b = brush.value
  const el = wysiwyg.value
  if (!b || !el || editMode.value !== 'wysiwyg') return
  const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
  if (!sel || !sel.rangeCount || sel.isCollapsed || !sel.anchorNode || !el.contains(sel.anchorNode)) return
  const text = sel.toString()
  if (!text || !text.trim()) return
  let html = escapeHtml(text)
  if (b.fontSize) html = '<span style="font-size:' + escapeHtml(b.fontSize) + '">' + html + '</span>'
  if (b.bold) html = '<strong>' + html + '</strong>'
  if (b.italic) html = '<em>' + html + '</em>'
  focusWysiwyg()
  try {
    document.execCommand('insertHTML', false, html)
  } catch (_) {
    return
  }
  if (b.blockStyle) {
    let node = sel.anchorNode
    while (node && node !== el) {
      if (node.nodeType === 1 && /^(P|DIV|H[1-4]|BLOCKQUOTE|LI)$/.test(node.nodeName || '')) {
        b.blockStyle.split(';').forEach((pair) => {
          const idx = pair.indexOf(':')
          if (idx > 0) node.style.setProperty(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim())
        })
        break
      }
      node = node.parentNode
    }
  }
  brush.value = null
  onWysiwygInput()
  syncActiveFormats()
  toast('格式已套用', 'success')
}

function onEditorMouseUp() {
  syncActiveFormats()
  if (brush.value) applyFormatBrush()
}

function onEditorKeyUp(e) {
  syncActiveFormats()
  if (brush.value && e.key !== 'Escape') applyFormatBrush()
}

function onDocumentKeyDown(e) {
  if (e.key === 'Escape' && brush.value) {
    brush.value = null
    e.preventDefault()
  }
}

/** 清除格式：有选中只清选中，没选中清整篇；保留段落换行 */
function clearFormatting() {
  brush.value = null
  if (editMode.value === 'wysiwyg') {
    const el = wysiwyg.value
    if (!el) return
    const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
    if (sel && sel.rangeCount && !sel.isCollapsed && sel.anchorNode && el.contains(sel.anchorNode)) {
      const plain = sel.toString()
      const range = sel.getRangeAt(0)
      range.deleteContents()
      range.insertNode(plainTextFragment(plain))
      sel.removeAllRanges()
      onWysiwygInput()
      syncWysiwygFromMarkdown()
      placeCaretAtEnd()
    } else {
      form.value.content = normalizePlainText(el.innerText || el.textContent || '')
      nextTick(() => {
        syncWysiwygFromMarkdown()
        placeCaretAtEnd()
      })
    }
    return
  }
  form.value.content = stripMarkdownFormatting(form.value.content)
  nextTick(resizeTextarea)
}

watch(() => form.value.content, () => {
  if (editMode.value === 'source') nextTick(resizeTextarea)
})

/* ---- 本地自动保存草稿（localStorage，不依赖登录/网络，防忘记保存丢失） ---- */
const DRAFT_KEY = 'allfund_article_draft_v1'
// 草稿 key 按「文章 id（编辑）/ 新建」区分，避免不同文章互相覆盖
const draftKey = computed(() => isEdit.value ? (DRAFT_KEY + '_edit_' + route.params.id) : (DRAFT_KEY + '_new'))
const autoSaveState = ref('idle') // idle | dirty | saved | error
const autoSavedAt = ref(0)
const draftFound = ref(null) // { form, savedAt } 检测到的本地草稿
const autoSaveText = computed(() => {
  if (autoSaveState.value === 'dirty') return '正在输入，稍后自动存到本机…'
  if (autoSaveState.value === 'saved' && autoSavedAt.value) {
    return '已自动存到本机 ' + new Date(autoSavedAt.value).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + '（关闭页面也不会丢）'
  }
  if (autoSaveState.value === 'error') return '本机保存失败，请及时点「保存草稿」'
  return '输入内容会自动存到本机浏览器，忘记发布也能找回'
})
const draftTimeText = computed(() => {
  if (!draftFound.value?.savedAt) return ''
  return new Date(draftFound.value.savedAt).toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  })
})
const draftWordCount = computed(() => (draftFound.value?.form?.content || '').replace(/\s/g, '').length)

function readLocalDraft() {
  try {
    const raw = localStorage.getItem(draftKey.value)
    if (!raw) return null
    const d = JSON.parse(raw)
    // 结构校验 + 至少有标题或正文才算有效草稿
    if (!d || !d.form || typeof d.form !== 'object') return null
    if (!(d.form.title || '').trim() && !(d.form.content || '').trim()) return null
    return d
  } catch (e) {
    return null
  }
}

function clearLocalDraft() {
  try { localStorage.removeItem(draftKey.value) } catch (e) { /* 隐私模式下忽略 */ }
}

let autoSaveTimer = null
let initializing = true // load() 回填服务器内容期间暂停自动保存，避免覆盖本地草稿
function scheduleAutoSave() {
  // 初始化回填 / 恢复提示未处理时不写草稿，等用户选「恢复/丢弃」后再开始自动保存
  if (initializing || draftFound.value) return
  autoSaveState.value = 'dirty'
  clearTimeout(autoSaveTimer)
  autoSaveTimer = setTimeout(() => {
    const f = form.value
    // 全空则不写草稿（避免空白草稿占位）
    if (!(f.title || '').trim() && !(f.content || '').trim()) {
      clearLocalDraft()
      autoSaveState.value = 'idle'
      return
    }
    try {
      localStorage.setItem(draftKey.value, JSON.stringify({
        form: {
          title: f.title || '', summary: f.summary || '', tagsRaw: f.tagsRaw || '',
          cover_image: f.cover_image || '', content: f.content || '', category: f.category || 'blog',
        },
        savedAt: Date.now(),
      }))
      autoSavedAt.value = Date.now()
      autoSaveState.value = 'saved'
    } catch (e) {
      autoSaveState.value = 'error' // 容量超限/隐私模式，提示手动保存
    }
  }, 1200)
}

// 只在表单字段真正变化时触发；load() 回填服务器内容也算一次变化，
// 但下面的 checkLocalDraft() 会在 load 之后比对，若一致则不提示恢复。
watch(form, () => scheduleAutoSave(), { deep: true })

function checkLocalDraft() {
  const d = readLocalDraft()
  if (!d) return
  const f = form.value
  // 与当前编辑器内容一致（例如刚存过又刷新），无需提示
  const same = ['title', 'summary', 'tagsRaw', 'cover_image', 'content', 'category']
    .every(k => (d.form[k] || '') === (f[k] || ''))
  if (same) { autoSavedAt.value = d.savedAt || Date.now(); autoSaveState.value = 'saved'; return }
  draftFound.value = d
}

function restoreDraft() {
  if (!draftFound.value) return
  const d = draftFound.value
  form.value = {
    title: d.form.title || '', summary: d.form.summary || '', tagsRaw: d.form.tagsRaw || '',
    cover_image: d.form.cover_image || '', content: d.form.content || '', category: d.form.category || 'blog',
  }
  draftFound.value = null
  autoSavedAt.value = d.savedAt || Date.now()
  autoSaveState.value = 'saved'
  toast('已恢复本机草稿', 'success')
  nextTick(() => {
    syncWysiwygFromMarkdown()
    resizeTextarea()
  })
}

function discardDraft() {
  clearLocalDraft()
  draftFound.value = null
  autoSaveState.value = 'idle'
  toast('已丢弃本机草稿', 'info')
}

/** 分类选项（与 DB CHECK 约束一致） */
const categoryOptions = [
  { value: 'blog', label: '文章' },
  { value: 'film', label: '影视' },
  { value: 'food', label: '美食' },
  { value: 'game', label: '游戏' },
]
const scheduleMode = ref('now') // 'now' | 'scheduled'
const scheduledAt = ref('')    // datetime-local 字符串（本地时间）

// 公众号同步发布
const wechatEnabled = ref(false)
const wechatAccount = ref('changzhou-xiaochu') // changzhou-xiaochu | changzhou-dachu | custom
// 公众号署名（服务端另有权威映射，这里只负责传对应值）
const WECHAT_AUTHOR = {
  'changzhou-xiaochu': '小厨',
  'changzhou-dachu': '大厨',
}
const wechatAppId = ref('')
const wechatAppSecret = ref('')
const wechatArticleType = ref('news')
const wechatTitle = ref('')
const wechatAuthor = ref(WECHAT_AUTHOR['changzhou-xiaochu'])
const wechatDigest = ref('')
const wechatSourceUrl = ref('')
const wechatThumbId = ref('')
const wechatCoverUrl = ref('')
const wechatNewImageId = ref('')
const wechatImageList = ref([])
const wechatCrop = reactive({ ratio: '2.35_1', x1: '0', y1: '0', x2: '1', y2: '1' })
const wechatCrops = ref([])
const wechatProductKey = ref('')
const wechatOpenComment = ref(true)
const wechatFansOnlyComment = ref(false)
const wechatUploading = ref(false)
const wechatUploadMsg = ref('')
const wechatUploadKind = ref('cover')
const wechatFileInput = ref(null)
const wechatResult = ref(null)  // { success, message/error } | null
const wechatPublishing = ref(false)
const detectedIp = ref('')
const detectingIp = ref(false)

/** 检测 EdgeOne 函数当前出口 IP（用于填入微信白名单） */
async function detectEgressIp() {
  detectingIp.value = true
  detectedIp.value = ''
  try {
    const res = await fetch('/api/detect-ip')
    const data = await res.json()
    if (data.ip && data.ip !== 'unknown') {
      detectedIp.value = data.ip
    }
  } catch (_) {
    detectedIp.value = ''
  } finally {
    detectingIp.value = false
  }
}

/** 勾选/取消同步时触发 IP 检测 */
watch(wechatEnabled, (val) => {
  if (val) detectEgressIp()
})
watch(wechatAccount, (key) => {
  // 切换公众号时更新默认署名；用户仍可手动修改推送区里的作者
  wechatAuthor.value = WECHAT_AUTHOR[key] || ''
})

/** 复制 IP 到剪贴板 */
async function copyIp() {
  try {
    await navigator.clipboard.writeText(detectedIp.value)
    toast('IP 已复制', 'success')
  } catch (_) {
    toast('复制失败，请手动选择', 'error')
  }
}

/** 编辑器返回目标：博客文章回 /blog，其余回 /content（依据路由前缀判断） */
function returnToList() {
  return route.path.startsWith('/blog/editor') ? '/blog' : '/content'
}

function goBack() {
  router.replace(returnToList())
}

/** 将 UTC ISO 时间转为本地 datetime-local 输入值（YYYY-MM-DDTHH:MM） */
function toLocalInput(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

async function load() {
  if (!canManageContent.value) {
    router.replace(returnToList())
    return
  }
  if (isEdit.value) {
    try {
      const a = await getArticle(route.params.id)
      if (!a) {
        toast('文章不存在', 'error')
        router.replace(returnToList())
        return
      }
      form.value = {
        title: a.title,
        summary: a.summary || '',
        tagsRaw: (a.tags || []).join(', '),
        cover_image: a.cover_image || '',
        content: a.content || '',
        category: a.category || 'blog',
      }
      // 回填定时发布状态（仅当为定时草稿时）
      if (a.scheduled_at && a.status === 'draft') {
        scheduleMode.value = 'scheduled'
        scheduledAt.value = toLocalInput(a.scheduled_at)
      } else {
        scheduleMode.value = 'now'
        scheduledAt.value = ''
      }
    } catch (e) {
      toast('加载失败：' + (e.message || e), 'error')
    }
  }
}

function parseTags(raw) {
  return String(raw || '')
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

async function onFileChange(e) {
  const file = e.target.files && e.target.files[0]
  if (!file) return
  try {
    const { url } = await uploadArticleImage(file)
    lastUploadedUrl.value = url
    form.value.content += `\n![${file.name}](${url})\n`
    nextTick(() => {
      syncWysiwygFromMarkdown()
      resizeTextarea()
    })
    toast('图片已上传并插入', 'success')
  } catch (err) {
    toast('上传失败：' + (err.message || err), 'error')
  }
  e.target.value = ''
}

function insertImage() {
  if (fileInput.value) fileInput.value.click()
}

// —— Markdown 格式工具栏：基于 textarea 选区插入语法 ——
function applyWrap(before, after, placeholder) {
  if (editMode.value === 'wysiwyg') {
    if (before === '**' && after === '**') return execRich('bold')
    if (before === '*' && after === '*') return execRich('italic')
    if (before === '[') {
      const url = window.prompt('链接地址', 'https://')
      if (!url) return
      return execRich('createLink', url)
    }
    return
  }
  const ta = textarea.value
  if (!ta) return
  const start = ta.selectionStart
  const end = ta.selectionEnd
  const selected = form.value.content.substring(start, end) || placeholder
  form.value.content =
    form.value.content.substring(0, start) + before + selected + after + form.value.content.substring(end)
  const caret = start + before.length
  nextTick(() => {
    ta.focus()
    ta.selectionStart = caret
    ta.selectionEnd = caret + selected.length
  })
}

function applyLinePrefix(prefix) {
  if (editMode.value === 'wysiwyg') {
    const richMap = {
      '## ': ['formatBlock', 'h2'],
      '### ': ['formatBlock', 'h3'],
      '> ': ['formatBlock', 'blockquote'],
      '- ': ['insertUnorderedList', null],
      '1. ': ['insertOrderedList', null],
    }
    const cmd = richMap[prefix]
    if (cmd) execRich(cmd[0], cmd[1])
    return
  }
  const ta = textarea.value
  if (!ta) return
  const start = ta.selectionStart
  const val = form.value.content
  const lineStart = val.lastIndexOf('\n', start - 1) + 1
  form.value.content = val.substring(0, lineStart) + prefix + val.substring(lineStart)
  nextTick(() => {
    ta.focus()
    ta.selectionStart = ta.selectionEnd = start + prefix.length
  })
}

function applyBlock(text) {
  if (editMode.value === 'wysiwyg') {
    if (text === '---') insertRichHtml('<hr />')
    return
  }
  const ta = textarea.value
  if (!ta) return
  const start = ta.selectionStart
  const val = form.value.content
  const before = val.substring(0, start)
  const needsNlBefore = before && !before.endsWith('\n') ? '\n' : ''
  const snippet = needsNlBefore + text + '\n'
  form.value.content = before + snippet + val.substring(start)
  nextTick(() => {
    ta.focus()
    ta.selectionStart = ta.selectionEnd = start + snippet.length
  })
}

function applyAlign(align) {
  if (editMode.value === 'wysiwyg') {
    const richCmd = {
      left: 'justifyLeft', center: 'justifyCenter', right: 'justifyRight', justify: 'justifyFull',
    }[align]
    if (richCmd) execRich(richCmd)
    return
  }
  const ta = textarea.value
  if (!ta) return
  const start = ta.selectionStart
  const end = ta.selectionEnd
  const val = form.value.content
  const selected = val.substring(start, end) || '对齐的文字'
  const block = ':::' + align + '\n' + selected + '\n:::'
  const before = val.substring(0, start)
  const after = val.substring(end)
  const prefix = before && !before.endsWith('\n') ? '\n' : ''
  const suffix = after && !after.startsWith('\n') ? '\n' : ''
  const snippet = prefix + block + suffix
  form.value.content = before + snippet + after
  const caret = start + prefix.length + (':::' + align + '\n').length
  nextTick(() => {
    ta.focus()
    ta.selectionStart = ta.selectionEnd = caret
  })
}

/** 代码块：将选区（或占位文字）用 ``` 围栏包裹 */
function applyCodeBlock() {
  if (editMode.value === 'wysiwyg') {
    const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
    const code = (sel && !sel.isCollapsed && sel.toString()) || '在此粘贴代码'
    insertRichHtml('<pre><code>' + escapeHtml(code) + '</code></pre>')
    return
  }
  const ta = textarea.value
  if (!ta) return
  const start = ta.selectionStart
  const end = ta.selectionEnd
  const val = form.value.content
  const selected = val.substring(start, end) || '在此粘贴代码'
  const block = '```\n' + selected + '\n```'
  const before = val.substring(0, start)
  const after = val.substring(end)
  const prefix = before && !before.endsWith('\n') ? '\n' : ''
  const suffix = after && !after.startsWith('\n') ? '\n' : ''
  const snippet = prefix + block + suffix
  form.value.content = before + snippet + after
  const caret = start + prefix.length + ('```\n').length
  nextTick(() => {
    ta.focus()
    ta.selectionStart = ta.selectionEnd = caret
  })
}

/**
 * 把剪贴板里的 HTML 表格转成 GFM Markdown 表格语法。
 * 从 Word / Excel / WPS / 网页复制的表格，剪贴板 text/html 里带 <table>，
 * textarea 只能收纯文本，故先转成 | 列 | 语法再插入，渲染端已支持 GFM 表格。
 * 返回空串表示不是表格（交给后续代码识别逻辑）。
 */
function htmlTableToMarkdown(html) {
  if (!html || !/<table[\s>]/i.test(html)) return ''
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const table = doc.querySelector('table')
    if (!table) return ''
    const rows = []
    for (const tr of table.querySelectorAll('tr')) {
      const cells = []
      for (const cell of tr.querySelectorAll('th, td')) {
        // <br> 在 textContent 里不产字符，先替换成空格，避免相邻文字粘连
        cell.querySelectorAll('br').forEach((br) => br.replaceWith(doc.createTextNode(' ')))
        let t = (cell.textContent || '').replace(/\s+/g, ' ').trim()
        t = t.replace(/\|/g, '\\|') // 转义单元格内竖线，避免破坏列结构
        cells.push(t)
      }
      if (cells.length) rows.push(cells)
    }
    if (!rows.length) return ''
    const colCount = Math.max.apply(null, rows.map((r) => r.length))
    if (!colCount) return ''
    rows.forEach((r) => { while (r.length < colCount) r.push('') })
    const lines = []
    lines.push('| ' + rows[0].join(' | ') + ' |')
    lines.push('| ' + Array(colCount).fill('---').join(' | ') + ' |')
    for (let i = 1; i < rows.length; i++) lines.push('| ' + rows[i].join(' | ') + ' |')
    return lines.join('\n')
  } catch {
    return ''
  }
}

/**
 * 粘贴时自动识别多行代码：若粘贴内容含换行、且未被 ``` 围栏包裹、
 * 且看起来像代码（含常见语法特征），则自动包成代码块，避免丢失格式。
 */
function onPaste(e) {
  const ta = textarea.value
  if (!ta) return
  const cd = e.clipboardData || (window.clipboardData)
  // 优先处理 HTML 表格：转成 GFM 表格语法插入（textarea 只收纯文本）
  const html = cd ? cd.getData('text/html') : ''
  const mdTable = htmlTableToMarkdown(html)
  if (mdTable) {
    e.preventDefault()
    const start = ta.selectionStart
    const end = ta.selectionEnd
    const val = form.value.content
    const before = val.substring(0, start)
    const after = val.substring(end)
    const prefix = before && !before.endsWith('\n') ? '\n' : ''
    const suffix = after && !after.startsWith('\n') ? '\n' : ''
    const snippet = prefix + mdTable + suffix
    form.value.content = before + snippet + after
    const caret = start + snippet.length
    nextTick(() => {
      ta.focus()
      ta.selectionStart = ta.selectionEnd = caret
    })
    return
  }
  const text = cd ? cd.getData('text') : ''
  if (!text || !text.includes('\n')) return
  // 已经是用 ``` 包裹的代码块则保持原样
  if (/^```[\s\S]*```$/.test(text.trim())) return
  // 启发式：避免把含分号的正文散文误判为代码。
  // 判定为「像代码」需满足：行首出现典型关键字，或存在花括号/行尾分号/::/->/赋值/函数调用式写法，
  // 且至少 2 行呈现代码特征（单处分号的正文不会被误伤）。
  const kwRe = /^\s*(#include|import\s|from\s|def\s|class\s|function|public|private|protected|void|int\s|const\s|let\s|var\s|return|if\s|for\s|while\s|#!|<!--|<\?php|package\s|using\s|select\s|from\s)/m
  const codeLineRe = /[{}]|;\s*$|::|-->>|=\s*\S|^[A-Za-z_][A-Za-z0-9_]*\s*\(/
  const lines = text.split('\n').filter((l) => l.trim())
  const codeLikeLines = lines.filter((l) => codeLineRe.test(l)).length
  const looksLikeCode = kwRe.test(text) || codeLikeLines >= 2
  if (!looksLikeCode) return
  e.preventDefault()
  const start = ta.selectionStart
  const end = ta.selectionEnd
  const val = form.value.content
  const block = '```\n' + text.replace(/\n+$/, '') + '\n```'
  const before = val.substring(0, start)
  const after = val.substring(end)
  const prefix = before && !before.endsWith('\n') ? '\n' : ''
  const suffix = after && !after.startsWith('\n') ? '\n' : ''
  const snippet = prefix + block + suffix
  form.value.content = before + snippet + after
  const caret = start + snippet.length
  nextTick(() => {
    ta.focus()
    ta.selectionStart = ta.selectionEnd = caret
  })
}

// —— 字号 / 行间距 / 段后距（仿公众号编辑器）——
function parseStyleStr(str) {
  const obj = {}
  String(str || '').split(';').forEach((d) => {
    const i = d.indexOf(':')
    if (i === -1) return
    const k = d.slice(0, i).trim().toLowerCase()
    const v = d.slice(i + 1).trim().toLowerCase()
    if (k && v) obj[k] = v
  })
  return obj
}
function styleObjToStr(obj) {
  return Object.keys(obj).map((k) => k + ':' + obj[k]).join(';')
}

/**
 * 把光标所在行（或选区扩展到的整行范围）用 :::style 块包裹，并合并/删除指定样式属性。
 * 若该范围已是 :::style 块，则就地合并，避免嵌套。
 */
function applyBlockStyle(prop, value) {
  if (editMode.value === 'wysiwyg') {
    applyRichBlockStyle(prop, value)
    return
  }
  const ta = textarea.value
  if (!ta) return
  const val = form.value.content
  const start = ta.selectionStart
  const end = ta.selectionEnd
  const lineStart = val.lastIndexOf('\n', start - 1) + 1
  let lineEnd = val.indexOf('\n', end)
  if (lineEnd === -1) lineEnd = val.length
  const before = val.substring(0, lineStart)
  let block = val.substring(lineStart, lineEnd)
  const after = val.substring(lineEnd)
  let lines = block.split('\n')
  let existing = ''
  if (lines[0].trim().startsWith(':::style')) {
    existing = lines[0].replace(/^:::\s*style\s*/, '').trim()
    if (lines[lines.length - 1].trim() === ':::') lines.pop()
    lines = lines.slice(1)
    block = lines.join('\n')
  }
  const styles = parseStyleStr(existing)
  if (value) styles[prop] = value
  else delete styles[prop]
  const newStyle = styleObjToStr(styles)
  const snippet = newStyle ? ':::style ' + newStyle + '\n' + block + '\n:::' : block
  const prefix = before && !before.endsWith('\n') ? '\n' : ''
  const suffix = after && !after.startsWith('\n') ? '\n' : ''
  form.value.content = before + prefix + snippet + suffix + after
  const caret = start + prefix.length
  nextTick(() => {
    ta.focus()
    ta.selectionStart = ta.selectionEnd = caret
  })
}

/** 字号：有选区 → 行内 [[fs:..]]；无选区 → 块级 :::style font-size */
function applyFontSize(size) {
  if (editMode.value === 'wysiwyg') {
    const sel = typeof window.getSelection === 'function' ? window.getSelection() : null
    const text = (sel && !sel.isCollapsed && sel.toString()) || '文字'
    insertRichHtml('<span style="font-size:' + size + '">' + escapeHtml(text) + '</span>')
    return
  }
  const ta = textarea.value
  if (!ta) return
  const start = ta.selectionStart
  const end = ta.selectionEnd
  if (start !== end) {
    const val = form.value.content
    const selected = val.substring(start, end)
    const wrap = '[[fs:' + size + ']]' + selected + '[[/fs]]'
    form.value.content = val.substring(0, start) + wrap + val.substring(end)
    const caret = start + wrap.length
    nextTick(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = caret })
  } else {
    applyBlockStyle('font-size', size)
  }
}
function applyLineHeight(lh) { applyBlockStyle('line-height', lh) }
function applyParaSpacing(mb) { applyBlockStyle('margin-bottom', mb) }

async function onSave(targetStatus) {
  complianceHits.value = []
  errorMsg.value = ''
  if (!form.value.title.trim()) {
    errorMsg.value = '请填写标题'
    toast('请填写文章标题', 'error')
    return
  }
  if (!form.value.content.trim()) {
    errorMsg.value = '请填写正文'
    toast('请填写正文内容', 'error')
    return
  }
  const hits = checkCompliance(form.value.title + ' ' + form.value.summary + ' ' + form.value.content)
  if (hits.length) {
    // 仅提示，不拦截
    toast('提示：内容包含敏感词「' + hits.join('、') + '」，请确认无误后继续', 'warning')
  }
  // 定时发布校验：选中定时模式且点击发布时，时间必须晚于当前
  if (scheduleMode.value === 'scheduled' && targetStatus === 'published') {
    if (!scheduledAt.value) {
      errorMsg.value = '请选择定时发布的时间'
      toast('请选择定时发布的时间', 'error')
      return
    }
    const t = new Date(scheduledAt.value)
    if (isNaN(t.getTime()) || t.getTime() <= Date.now()) {
      errorMsg.value = '定时发布时间必须晚于当前时间'
      toast('定时发布时间必须晚于当前时间', 'error')
      return
    }
  }
  saving.value = true
  savingAction.value = targetStatus
  uploadProgress.value = null
  try {
    const payload = {
      title: form.value.title.trim(),
      summary: form.value.summary.trim(),
      content: form.value.content,
      cover_image: form.value.cover_image.trim() || null,
      tags: parseTags(form.value.tagsRaw),
      category: form.value.category || 'blog',
      status: targetStatus,
      // 定时发布：仅在「定时模式 + 点击发布」时透传未来时间；其他情况清空定时
      scheduled_at: (scheduleMode.value === 'scheduled' && targetStatus === 'published')
        ? new Date(scheduledAt.value).toISOString()
        : null,
      // 分块上传进度回调
      onProgress: (done, total) => { uploadProgress.value = { done, total } },
      // 网络重试回调：单步失败自动重试时通知用户
      onRetry: (nextAttempt, maxAttempts) => {
        const msg = targetStatus === 'published' ? '发布' : '保存'
        toast(msg + ' 网络慢，正在自动重试 (' + nextAttempt + '/' + maxAttempts + ')…', 'info')
      },
    }
    // 分块上传：Edge Function 在新加坡执行，国内弱网给 180 秒
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 180000)
    let result
    if (isEdit.value) {
      result = await Promise.race([
        updateArticle(route.params.id, payload),
        new Promise((_, reject) =>
          controller.signal.addEventListener('abort', () => reject(new Error('请求超时，请检查网络后重试')))
        )
      ])
    } else {
      result = await Promise.race([
        createArticle(payload),
        new Promise((_, reject) =>
          controller.signal.addEventListener('abort', () => reject(new Error('请求超时，请检查网络后重试')))
        )
      ])
    }
    clearTimeout(timer)
    uploadProgress.value = null
    // 已成功写入服务端，清除本机自动保存草稿，避免下次进入误提示恢复
    clearTimeout(autoSaveTimer)
    clearLocalDraft()
    draftFound.value = null
    autoSaveState.value = 'idle'
    toast(result && result.scheduled ? '已设置定时发布' : (targetStatus === 'published' ? '已发布' : '已保存草稿'), 'success')

    // 公众号同步发布（仅在「已发布」状态且用户开启了微信同步时触发）
    // 预设公众号无需手填凭据；自定义公众号需填全 AppID/AppSecret
    const wxReady = wechatAccount.value !== 'custom'
      || (wechatAppId.value.trim() && wechatAppSecret.value.trim())
    if (targetStatus === 'published' && wechatEnabled.value && wxReady) {
      await pushToWechat(result && result.id ? result.id : route.params.id)
    }

    router.replace(returnToList())
  } catch (err) {
    uploadProgress.value = null
    const msg = err.message || String(err)
    if (msg.indexOf('COMPLIANCE_VIOLATION') !== -1) {
      const m = msg.match(/COMPLIANCE_VIOLATION:\s*(.+)$/)
      toast('提示：内容包含敏感词「' + (m ? m[1] : '不合规表述') + '」', 'warning')
    } else if (msg === '请求超时，请检查网络后重试' || msg.indexOf('abort') !== -1 || msg.indexOf('timeout') !== -1) {
      toast('发布超时，请检查网络连接后重试', 'error')
    } else {
      errorMsg.value = '保存失败：' + msg
      toast('保存失败：' + msg, 'error')
    }
  } finally {
    saving.value = false
    savingAction.value = null
  }
}

/**
 * Markdown → 微信公众号 HTML（简化版，与 functions/api/wechat-publish.js 保持一致）
 */
function mdToWechatHtml(md) {
  if (!md) return ''
  let html = md
    .replace(/```(\w*)\n([\s\S]*?)```/g, (_, lang, code) =>
      '<pre style="background:#f5f5f5;padding:12px;border-radius:4px;overflow-x:auto;font-size:14px;line-height:1.6;"><code>' + code.trim().replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;') + '</code></pre>')
    .replace(/`([^`]+)`/g, '<code style="background:#f0f0f0;padding:2px 4px;border-radius:3px;font-size:14px;">$1</code>')
    .replace(/^#### (.+)$/gm, '<h4 style="font-size:16px;font-weight:bold;margin:16px 0 8px;">$1</h4>')
    .replace(/^### (.+)$/gm, '<h3 style="font-size:18px;font-weight:bold;margin:18px 0 8px;">$1</h3>')
    .replace(/^## (.+)$/gm, '<h2 style="font-size:20px;font-weight:bold;margin:20px 0 10px;">$1</h2>')
    .replace(/^# (.+)$/gm, '<h1 style="font-size:22px;font-weight:bold;margin:22px 0 10px;">$1</h1>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" style="color:#1d70b8;text-decoration:none;">$1</a>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;display:block;" />')
    .replace(/^&gt; (.+)$/gm, '<blockquote style="border-left:4px solid #b1b4b6;padding:8px 14px;color:#505050;margin:8px 0;">$1</blockquote>')
    .replace(/^- (.+)$/gm, '<li style="margin:4px 0;list-style:disc inside;">$1</li>')
    .replace(/^\d+\. (.+)$/gm, '<li style="margin:4px 0;list-style:decimal inside;">$1</li>')
    .replace(/^---$/gm, '<hr style="border:none;border-top:1px solid #ddd;margin:16px 0;" />')
    .replace(/\n\n+/g, '</p><p style="margin:0 0 24px;font-size:17px;line-height:1.6;text-align:justify;text-justify:inter-ideograph;">')
    .replace(/\n/g, '<br />')
  if (!html.startsWith('<')) html = '<p style="margin:0 0 24px;font-size:17px;line-height:1.6;text-align:justify;text-justify:inter-ideograph;">' + html + '</p>'
  return html
}

/** 翻译微信错误码 */
function translateWechatErr(code, msg) {
  const map = {
    40013: 'AppID 不正确',
    40001: 'access_token 无效或过期',
    40125: 'AppSecret 不正确',
    40164: 'IP 不在白名单中（请将当前公网 IP 加入公众号后台 IP 白名单）',
    48001: '该账号未开通群发接口权限，需完成微信认证并开通「发布能力」',
    45009: '今日群发次数已达上限',
    45027: '草稿箱已达上限',
    50007: '图文消息内容不合法',
  }
  return map[code] || msg || '未知错误'
}

/** 公众号图片上传：封面永久素材 / 图片消息永久素材 / 正文内图片 */
function triggerWechatUpload(kind) {
  wechatUploadKind.value = kind
  wechatUploadMsg.value = ''
  if (wechatFileInput.value) wechatFileInput.value.click()
}

async function onWechatFileChange(e) {
  const file = e.target.files && e.target.files[0]
  if (!file) return
  e.target.value = ''
  const kind = wechatUploadKind.value
  const isContent = kind === 'content'
  if (isContent && !/\.(jpe?g|png)$/i.test(file.name || '')) {
    wechatUploadMsg.value = '正文图片仅支持 jpg / png'
    return
  }
  if (file.size > (isContent ? 1024 * 1024 : 10 * 1024 * 1024)) {
    wechatUploadMsg.value = isContent ? '正文图片不能超过 1MB' : '封面图片不能超过 10MB'
    return
  }
  wechatUploading.value = true
  wechatUploadMsg.value = '上传中…'
  try {
    const dataURL = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(new Error('读取图片失败'))
      reader.readAsDataURL(file)
    })
    const payload = {
      account: wechatAccount.value,
      action: 'upload_image',
      kind: isContent ? 'content' : 'cover',
      filename: file.name,
      data: dataURL,
    }
    if (wechatAccount.value === 'custom') {
      payload.appid = wechatAppId.value.trim()
      payload.appsecret = wechatAppSecret.value.trim()
    }
    const res = await fetch('/api/wechat-publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await res.json()
    if (!res.ok || !data.success) throw new Error(data.error || '上传失败')
    if (isContent) {
      if (data.url) {
        form.value.content = (form.value.content || '').trimEnd() + '\n\n![图片](' + data.url + ')\n'
        wechatUploadMsg.value = '正文图片已上传并插入文章末尾'
        toast('正文图片已插入', 'success')
      }
    } else if (kind === 'cover') {
      wechatThumbId.value = data.media_id || ''
      wechatCoverUrl.value = data.url || ''
      wechatUploadMsg.value = '封面已上传，media_id 已填入'
      toast('封面上传成功', 'success')
    } else {
      if (data.media_id) {
        wechatImageList.value.push(data.media_id)
        wechatUploadMsg.value = '图片已上传并加入图片列表'
        toast('图片上传成功', 'success')
      }
    }
  } catch (err) {
    wechatUploadMsg.value = '上传失败：' + (err.message || String(err))
    toast('微信图片上传失败', 'error')
  } finally {
    wechatUploading.value = false
  }
}

function addWechatImageId() {
  const id = wechatNewImageId.value.trim()
  if (!id) return
  if (wechatImageList.value.length >= 20) {
    toast('图片消息最多 20 张图片', 'error')
    return
  }
  wechatImageList.value.push(id)
  wechatNewImageId.value = ''
}

function moveWechatImage(idx, delta) {
  const next = idx + delta
  if (next < 0 || next >= wechatImageList.value.length) return
  const list = wechatImageList.value.slice()
  const tmp = list[idx]
  list[idx] = list[next]
  list[next] = tmp
  wechatImageList.value = list
}

function removeWechatImage(idx) {
  wechatImageList.value = wechatImageList.value.filter((_, i) => i !== idx)
}

function addWechatCrop() {
  const c = {
    ratio: wechatCrop.ratio,
    x1: String(wechatCrop.x1 ?? 0),
    y1: String(wechatCrop.y1 ?? 0),
    x2: String(wechatCrop.x2 ?? 1),
    y2: String(wechatCrop.y2 ?? 1),
  }
  wechatCrops.value = [...wechatCrops.value, c]
  toast('已添加一条封面裁剪', 'success')
}

/** 推送文章到微信公众号 — 通过 EdgeOne 函数代理调用微信 API */
async function pushToWechat(articleId = null) {
  wechatResult.value = null
  const wxTitle = wechatTitle.value.trim() || form.value.title.trim()
  if ([...wxTitle].length > 32) {
    const msg = '微信标题不能超过 32 字（当前 ' + [...wxTitle].length + ' 字），请在推送区「微信标题」填一个简短标题'
    wechatResult.value = { success: false, error: msg }
    toast(msg, 'error')
    return
  }
  wechatPublishing.value = true
  try {
    const res = await fetch('/api/wechat-publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        // 预设公众号只传标识，凭据在服务端；自定义公众号才传明文
        account: wechatAccount.value,
        appid: wechatAccount.value === 'custom' ? wechatAppId.value.trim() : '',
        appsecret: wechatAccount.value === 'custom' ? wechatAppSecret.value.trim() : '',
        title: wechatTitle.value.trim() || form.value.title.trim(),
        content: form.value.content,
        summary: form.value.summary.trim(),
        cover_image: form.value.cover_image.trim() || '',
        article_type: wechatArticleType.value,
        author: wechatAuthor.value.trim(),
        digest: wechatDigest.value.trim(),
        content_source_url: wechatSourceUrl.value.trim(),
        thumb_media_id: wechatThumbId.value.trim(),
        image_list: wechatImageList.value.slice(),
        crop_percent_list: wechatCrops.value.slice(),
        product_key: wechatProductKey.value.trim(),
        need_open_comment: wechatOpenComment.value ? 1 : 0,
        only_fans_can_comment: wechatFansOnlyComment.value ? 1 : 0,
      }),
    })
    const data = await res.json()
    // 用函数返回的实际出口 IP 更新界面显示
    if (data.egress_ip) detectedIp.value = data.egress_ip

    if (data.success) {
      wechatResult.value = { success: true, message: data.message }
      const pushedName = data.account_name || '公众号'
      toast('已同步推送到' + pushedName, 'success')
      // 记录已推送公众号，列表页「发布于 … · 已推送到 XX」直接展示
      // 写回失败不影响已推送成功的结果（RLS 或弱网时静默降级）
      const pushedId = articleId || route.params.id
      if (pushedId) {
        try {
          await markArticleWechatPushed(pushedId, pushedName)
        } catch (e) {
          console.warn('[article] 记录推送公众号失败:', e && e.message)
        }
      }
    } else {
      let errMsg = data.error || '公众号发布失败'
      // IP 错误时确保界面上的 IP 是精确值
      if (data.egress_ip && errMsg.indexOf('IP') !== -1) {
        detectedIp.value = data.egress_ip
      }
      wechatResult.value = { success: false, error: errMsg }
      toast(errMsg, 'error')
    }
  } catch (e) {
    const msg = e.message || String(e)
    wechatResult.value = { success: false, error: msg }
    toast(msg, 'error')
  } finally {
    wechatPublishing.value = false
  }
}

onMounted(async () => {
  document.addEventListener('selectionchange', onDocumentSelectionChange)
  document.addEventListener('keydown', onDocumentKeyDown)
  await load()
  checkLocalDraft()   // 回填完成后再检测本地草稿，避免回填内容触发的自动保存覆盖草稿
  initializing = false
  nextTick(() => {
    syncWysiwygFromMarkdown()
    resizeTextarea()
  })
})

onUnmounted(() => {
  document.removeEventListener('selectionchange', onDocumentSelectionChange)
  document.removeEventListener('keydown', onDocumentKeyDown)
  if (formatSyncRaf) cancelAnimationFrame(formatSyncRaf)
})
</script>

<style scoped>
.ed-page {
  max-width: var(--pc-max-width);
  margin: 0 auto;
  padding: var(--space-md);
}
.ed-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-md);
}
.ed-title {
  font-size: 24px;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0;
}
.ed-cancel {
  background: none;
  border: 1px solid #b1b4b6;
  color: var(--text-secondary);
  font-size: 14px;
  padding: 6px 14px;
  cursor: pointer;
}
.ed-cancel:hover { border-color: #1d70b8; color: #1d70b8; }
.ed-noauth {
  padding: 60px 0;
  text-align: center;
  color: #d4351c;
  font-size: 18px;
  font-weight: 700;
}
.ed-disclaimer {
  background: #f3f2f1;
  border-left: 4px solid #b1b4b6;
  padding: 10px 12px;
  font-size: 13px;
  color: var(--text-secondary);
  line-height: 1.6;
  margin-bottom: var(--space-md);
}
.ed-draft-restore {
  background: #e8f1fb;
  border-left: 4px solid #1d70b8;
  padding: 12px 14px;
  margin-bottom: var(--space-md);
  font-size: 14px;
  color: var(--text-primary);
}
.ed-draft-restore-text { line-height: 1.6; margin-bottom: 10px; }
.ed-draft-restore-ops { display: flex; gap: 8px; flex-wrap: wrap; }
.ed-draft-btn {
  padding: 7px 14px; font-size: 14px; cursor: pointer;
  background: #fff; color: #1d70b8; border: 2px solid #1d70b8;
}
.ed-draft-btn:hover { background: #eef6fc; }
.ed-draft-btn--restore { background: #1d70b8; color: #fff; }
.ed-draft-btn--restore:hover { background: #003078; }
.ed-autosave-bar {
  display: flex; align-items: center; gap: 8px;
  font-size: 13px; color: var(--text-secondary); line-height: 1.4;
}
.ed-autosave-flag { width: 8px; height: 8px; flex: 0 0 8px; background: #b1b4b6; }
.ed-autosave-flag--dirty { background: #f47738; }
.ed-autosave-flag--saved { background: #00703c; }
.ed-autosave-flag--error { background: #d4351c; }
.ed-form { display: flex; flex-direction: column; gap: var(--space-md); }
.ed-field { display: flex; flex-direction: column; gap: 6px; }
.ed-label { font-size: 14px; font-weight: 700; color: var(--text-primary); }
.ed-input {
  border: 2px solid #b1b4b6;
  padding: 8px 10px;
  font-size: 15px;
  width: 100%;
  box-sizing: border-box;
}
.ed-input:focus { outline: 3px solid #ffdd00; border-color: #1d70b8; }
.ed-cover-row { display: flex; gap: 8px; align-items: center; }
.ed-cover-row .ed-input { flex: 1; }
.ed-useimg {
  flex: none;
  background: #f3f2f1;
  border: 1px solid #b1b4b6;
  color: #1d70b8;
  font-size: 13px;
  padding: 8px 10px;
  cursor: pointer;
  white-space: nowrap;
}
.ed-useimg:hover { background: #e8e8e8; }
.ed-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
  align-items: center;
}
.ed-tool-group {
  display: flex;
  gap: 4px;
  align-items: center;
  padding-right: 6px;
  border-right: 1px solid #b1b4b6;
}
.ed-tool-group:last-child { border-right: none; }
.ed-tool-label {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 700;
}
.ed-select {
  border: 1px solid #b1b4b6;
  background: #f3f2f1;
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 700;
  padding: 4px 6px;
  height: 32px;
  cursor: pointer;
  border-radius: 0;
}
.ed-select:hover { background: #e8e8e8; }
.ed-select:focus { outline: 3px solid #ffdd00; border-color: #1d70b8; }
.ed-tool {
  background: #f3f2f1;
  border: 1px solid #b1b4b6;
  color: #1d70b8;
  font-size: 13px;
  padding: 6px 8px;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 32px;
  height: 32px;
}
.ed-tool:hover { background: #e8e8e8; }
.ed-tool.active { background: #1d70b8; color: #fff; border-color: #1d70b8; }
.ed-brush-tip {
  background: #d6e8f5;
  border-left: 4px solid #1d70b8;
  color: #0b0c0c;
  font-size: 13px;
  padding: 6px 10px;
  margin-bottom: 8px;
}
.ed-editor-wrap { position: relative; }
.ed-textarea {
  border: 2px solid #b1b4b6;
  padding: 10px;
  font-size: 15px;
  line-height: 1.7;
  width: 100%;
  min-height: 360px;
  box-sizing: border-box;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  resize: vertical;
  overflow: auto;
}
.ed-textarea:focus { outline: 3px solid #ffdd00; border-color: #1d70b8; }
.ed-wysiwyg {
  border: 2px solid #b1b4b6;
  padding: 14px 16px;
  min-height: 360px;
  font-size: 17px;
  line-height: 1.6;
  text-align: justify;
  text-justify: inter-ideograph;
  color: var(--text-primary);
  word-break: break-word;
  background: #fff;
  outline: none;
}
.ed-wysiwyg:focus { outline: 3px solid #ffdd00; border-color: #1d70b8; }
.ed-wysiwyg:empty::before { content: attr(data-placeholder); color: var(--text-muted); }
.ed-word-count { font-size: 13px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.ed-word-count strong { color: var(--brand); font-size: 14px; }
.ed-word-count--top { margin-bottom: 6px; }
.ed-word-count--bottom { margin: 6px 0 0; }
.ed-hint { font-size: 12px; color: var(--text-muted); margin: 6px 0 0; }
.ed-ip-box { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; background: #fff; border: 2px solid #1d70b8; margin-bottom: 10px; }
.ed-ip-value { font-size: 14px; font-weight: 700; color: #1d70b8; font-family: monospace; display: flex; align-items: center; gap: 8px; }
.ed-ip-loading, .ed-ip-err { color: #505050; font-weight: 400; font-family: inherit; }
.ed-ip-copy { font-size: 12px; padding: 2px 8px; border: 1px solid #1d70b8; background: #1d70b8; color: #fff; cursor: pointer; }
.ed-ip-copy:hover { background: #0b4f8a; }
.ed-textarea {
  border: 2px solid #b1b4b6;
  padding: 10px;
  font-size: 15px;
  line-height: 1.7;
  width: 100%;
  min-height: 320px;
  box-sizing: border-box;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  resize: vertical;
  overflow: auto;
}
.ed-textarea:focus { outline: 3px solid #ffdd00; border-color: #1d70b8; }
.ed-compliance {
  background: #fff;
  border: 2px solid #d4351c;
  border-left-width: 6px;
  padding: 10px 12px;
  color: #d4351c;
  font-size: 14px;
  font-weight: 700;
}
.ed-error {
  background: #fff;
  border: 2px solid #d4351c;
  border-left-width: 6px;
  padding: 10px 12px;
  color: #d4351c;
  font-size: 14px;
}
.ed-schedule { display: flex; flex-direction: column; gap: 8px; border: 1px solid #b1b4b6; padding: 12px; background: #f3f2f1; }
.ed-schedule-opts { display: flex; gap: 18px; }
.ed-radio { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 700; color: var(--text-primary); cursor: pointer; }
.ed-radio input { width: 16px; height: 16px; accent-color: #1d70b8; }
.ed-schedule-when { display: flex; flex-direction: column; gap: 4px; }
.ed-schedule-when .ed-input { max-width: 280px; }

/* 公众号同步发布 */
.ed-wechat { display: flex; flex-direction: column; gap: 10px; border: 1px solid #b1b4b6; padding: 12px; background: #f3f2f1; }
.ed-wechat__toggle { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 14px; font-weight: 700; color: var(--text-primary); }
.ed-wechat__toggle input[type="checkbox"] { width: 16px; height: 16px; accent-color: #1d70b8; cursor: pointer; }
.ed-wx-accounts { display: flex; flex-direction: column; gap: 6px; }
.ed-wx-account-opts { display: flex; flex-wrap: wrap; gap: 16px; }
.ed-wx-account { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; font-weight: 700; color: var(--text-primary); cursor: pointer; }
.ed-wx-account input[type="radio"] { width: 16px; height: 16px; accent-color: #1d70b8; cursor: pointer; }
.ed-wx-params { display: flex; flex-direction: column; gap: 8px; border-top: 1px solid #b1b4b6; padding-top: 10px; }
.ed-wx-opts { display: flex; flex-wrap: wrap; gap: 18px; }
.ed-wx-opt { display: inline-flex; align-items: center; gap: 6px; font-size: 14px; color: var(--text-primary); cursor: pointer; }
.ed-wx-opt input[type="checkbox"] { width: 16px; height: 16px; accent-color: #1d70b8; cursor: pointer; }
.ed-wx-upload { display: flex; flex-direction: column; gap: 6px; }
.ed-wx-upload-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ed-wx-upload-row .ed-input { flex: 1; min-width: 180px; }
.ed-wx-btn {
  background: #f3f2f1;
  border: 1px solid #b1b4b6;
  color: #1d70b8;
  font-size: 13px;
  font-weight: 700;
  padding: 7px 12px;
  cursor: pointer;
  white-space: nowrap;
}
.ed-wx-btn:hover:not(:disabled) { background: #e8e8e8; }
.ed-wx-btn:disabled { opacity: 0.5; cursor: default; }
.ed-wx-btn--sm { padding: 2px 8px; font-size: 12px; }
.ed-wx-cover { max-width: 160px; max-height: 100px; border: 1px solid #b1b4b6; display: block; }
.ed-wx-imgids { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.ed-wx-imgids li { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 12px; }
.ed-wx-imgid { flex: 1; min-width: 180px; word-break: break-all; }
.ed-wx-crop-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ed-wx-num { width: 66px; }
.ed-wx-crops { display: flex; flex-wrap: wrap; gap: 6px; }
.ed-wx-crop-item {
  display: inline-flex; align-items: center; gap: 6px;
  background: #fff; border: 1px solid #b1b4b6; padding: 2px 6px; font-size: 12px;
}

/* 微信发布结果 */
.ed-wechat-result {
  padding: 10px 14px;
  font-size: 14px;
  font-weight: 700;
  border-left-width: 5px;
  border-left-style: solid;
}
.ed-wechat-result--ok {
  background: #f0f9f0;
  border-color: #00703c;
  color: #00703c;
}
.ed-wechat-result--err {
  background: #fff2f0;
  border-color: #d4351c;
  color: #d4351c;
}
.ed-actions { display: flex; gap: var(--space-sm); margin-top: var(--space-sm); }
.ed-btn {
  flex: 1;
  border: none;
  font-size: 16px;
  font-weight: 700;
  padding: 12px;
  cursor: pointer;
}
.ed-btn:disabled { opacity: 0.6; cursor: default; }
.ed-btn--draft { background: #f3f2f1; color: var(--text-secondary); border: 1px solid #b1b4b6; }
.ed-btn--draft:hover:not(:disabled) { background: #e8e8e8; }
.ed-btn--pub { background: #1d70b8; color: #fff; }
.ed-btn--pub:hover:not(:disabled) { background: #003078; }

/* 预览区 Markdown 渲染样式（与文章详情保持一致） */
.ed-wysiwyg :deep(h1),
.ed-wysiwyg :deep(h2),
.ed-wysiwyg :deep(h3),
.ed-wysiwyg :deep(h4) {
  color: var(--text-primary);
  margin: 18px 0 8px;
  line-height: 1.4;
}
.ed-wysiwyg :deep(h1) { font-size: 22px; }
.ed-wysiwyg :deep(h2) { font-size: 20px; }
.ed-wysiwyg :deep(h3) { font-size: 18px; }
.ed-wysiwyg :deep(p) { margin: 0 0 24px; }
.ed-wysiwyg :deep(ul),
.ed-wysiwyg :deep(ol) { padding-left: 24px; margin: 0 0 12px; }
.ed-wysiwyg :deep(li) { margin-bottom: 6px; }
.ed-wysiwyg :deep(a) { color: #1d70b8; }
.ed-wysiwyg :deep(blockquote) {
  border-left: 4px solid #b1b4b6;
  margin: 0 0 12px;
  padding: 4px 14px;
  color: var(--text-secondary);
  background: #f3f2f1;
}
.ed-wysiwyg :deep(code) {
  background: #f3f2f1;
  padding: 1px 5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 14px;
}
.ed-wysiwyg :deep(pre) {
  background: #0b0c0c;
  color: #fff;
  padding: 12px 14px;
  overflow-x: auto;
  margin: 0 0 12px;
  white-space: pre;
}
.ed-wysiwyg :deep(pre code) { background: transparent; color: #fff; padding: 0; white-space: pre; }
.ed-wysiwyg :deep(img) { max-width: 100%; display: block; margin: 12px 0; }
.ed-wysiwyg :deep(hr) { border: none; border-top: 1px solid var(--border); margin: 24px 0; }
/* GFM 表格：方角、细边框、表头浅灰底（gov.uk 风格，无圆角/阴影） */
.ed-wysiwyg :deep(table) { width: 100%; border-collapse: collapse; margin: 0 0 var(--space-md); font-size: 15px; }
.ed-wysiwyg :deep(th),
.ed-wysiwyg :deep(td) { border: 1px solid var(--border); padding: 8px 10px; text-align: left; vertical-align: top; }
.ed-wysiwyg :deep(th) { background: #f3f2f1; font-weight: 700; }
.ed-wysiwyg :deep(.table-scroll) { width: 100%; overflow-x: auto; margin: 0 0 var(--space-md); }
.ed-wysiwyg :deep(.table-scroll table) { margin: 0; min-width: 480px; }
.ed-wysiwyg :deep(.align-left) { text-align: left; }
.ed-wysiwyg :deep(.align-center) { text-align: center; }
.ed-wysiwyg :deep(.align-right) { text-align: right; }
.ed-wysiwyg :deep(.align-justify) { text-align: justify; }
.ed-wysiwyg :deep(.align-center img) { margin-left: auto; margin-right: auto; }
.ed-wysiwyg :deep(.align-right img) { margin-left: auto; margin-right: 0; }
</style>

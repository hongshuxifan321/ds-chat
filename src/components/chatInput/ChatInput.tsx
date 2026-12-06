import clsx from 'clsx'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  IconCloseOutline16,
  IconGlobeLanguageOutline14,
  IconPaperclipOutline16,
  IconSendOutline16,
  IconStopFill16,
  IconThinkOutline14,
} from '../base/icons.js'
import { setSearch, setThinking, useSettings } from '../../services/settings.js'
import { useCoarsePointer, useIsMobile } from '../../app/viewport.js'
import { editMessage, sendMessage, stopReply, useChatStore } from '../../services/chat/store.js'
import {
  addEditFiles,
  cancelEdit,
  cropEditKept,
  prepareEdit,
  removeEditAdded,
  removeEditKept,
  replaceEditAdded,
  retryEditAdded,
  setEditText,
  useEditDraft,
} from '../../services/chat/editDraft.js'
import {
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  replaceDraftAttachment,
  retryDraftAttachment,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { loadFile } from '../../services/chat/db.js'
import { IconButton } from '../base/IconButton.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { ACCEPT, useUploads } from '../../services/attachments.js'
import { DraftAttachments } from './DraftAttachments.js'
import { EditKeptAttachments } from './EditKeptAttachments.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { Spectrum } from './Spectrum.js'
import { useTranslate } from '../../i18n/index.js'
import { getContextUsage } from '../../services/chat/context.js'
import { ContextCard, ContextMeter, ContextNotice } from './ContextMeter.js'
import { ImageCropDialog } from './ImageCropDialog.js'
import styles from './ChatInput.module.css'

/** 输入框：自适应高度的文本框 + 文件 + 深度思考与智能搜索开关 + 语音输入 + 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  // 切换目标时释放录音、转写和 DOM 状态；文字与附件由草稿服务保留。
  return <Input key={sessionId === null ? 'new' : `session:${sessionId}`} sessionId={sessionId} />
})

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const { text, attachments } = draft
  const setText = (value: string) => setDraftText(sessionId, value)
  // 编辑已发送的提问：编辑器借用同一块输入区，文字与附件独立于草稿
  const editing = useEditDraft((state) => state.target?.sessionId === sessionId)
  const editText = useEditDraft((state) => state.text)
  const editKept = useEditDraft((state) => state.kept)
  const editAdded = useEditDraft((state) => state.added)
  const value = editing ? editText : text
  const changeText = editing ? setEditText : setText
  const editReady = useUploads(() => prepareEdit() !== null)
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const thinking = useSettings((state) => state.thinking)
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const softKeyboard = useCoarsePointer()
  const search = useSettings((state) => state.search)
  const session = useChatStore((state) =>
    sessionId === null ? undefined : state.sessionCache[sessionId]
  )
  // 上下文占用：以最近一轮服务端返回的用量为基准，加上草稿的估算
  const usage = useMemo(() => getContextUsage(session, value), [session, value])
  const [explain, setExplain] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const togglesRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const toggles = togglesRef.current
    if (!toggles) {
      return
    }

    const updateLabels = () => {
      toggles.classList.remove(styles.collapsedToggles)
      toggles.classList.toggle(styles.collapsedToggles, toggles.scrollWidth > toggles.clientWidth)
    }

    updateLabels()
    const observer = new ResizeObserver(updateLabels)
    observer.observe(toggles)
    return () => observer.disconnect()
  }, [t])

  const acceptFiles = (files: File[]) => {
    if (files.length === 0 || useChatStore.getState().importingHistory || !ensureApiKey()) {
      return
    }
    const apiKey = useSettings.getState().apiKey ?? ''
    const error = editing ? addEditFiles(files, apiKey) : addDraftFiles(sessionId, files, apiKey)
    if (error) {
      showToast(error)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (useChatStore.getState().importingHistory || !ensureApiKey()) {
        return
      }
      const apiKey = useSettings.getState().apiKey ?? ''
      if (editing) {
        retryEditAdded(id, apiKey)
      } else {
        retryDraftAttachment(sessionId, id, apiKey)
      }
    },
    [editing, sessionId]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (useChatStore.getState().importingHistory) {
        return
      }
      if (editing) {
        removeEditAdded(id)
      } else {
        removeDraftAttachment(sessionId, id)
      }
    },
    [editing, sessionId]
  )
  const removeKept = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeEditKept(id)
      }
    },
    []
  )
  // 正在裁剪的附件：弹层里拿的是快照，确认时按 id 回草稿（或编辑态）里替换。
  // 弹层的图源在这里自建、在这里释放，不再依赖草稿上的预览字段。
  const [cropping, setCropping] = useState<{
    id: string
    file: File
    url: string
    source: 'draft' | 'added' | 'kept'
  } | null>(null)
  const cropFile = useCallback(
    (id: string) => {
      if (useChatStore.getState().importingHistory) {
        return
      }
      const source = getDraft(sessionId).attachments.find((item) => item.id === id)
      if (source) {
        setCropping({ id, file: source.file, url: URL.createObjectURL(source.file), source: 'draft' })
      }
    },
    [sessionId]
  )
  // 编辑态新加的附件：本地有 File，直接进已有的裁剪弹层
  const openAddedCrop = useCallback((id: string) => {
    const item = useEditDraft.getState().added.find((entry) => entry.id === id)
    if (item) {
      setCropping({ id, file: item.file, url: URL.createObjectURL(item.file), source: 'added' })
    }
  }, [])
  // 编辑态保留的原附件：只有 id，先把原件从 IndexedDB 读成 File 再裁剪
  const openKeptCrop = useCallback((id: string) => {
    const item = useEditDraft.getState().kept.find((entry) => entry.id === id)
    if (!item) {
      return
    }
    void loadFile(id).then((blob) => {
      if (!blob) {
        return
      }
      const file = new File([blob], item.name, { type: item.mimeType || blob.type })
      setCropping({ id, file, url: URL.createObjectURL(file), source: 'kept' })
    })
  }, [])
  // 换图或关掉弹层时释放上一张图的 object URL
  useEffect(() => {
    const url = cropping?.url
    return () => {
      if (url) {
        URL.revokeObjectURL(url)
      }
    }
  }, [cropping])
  const confirmCrop = useCallback(
    (cropped: File) => {
      if (cropping) {
        const apiKey = useSettings.getState().apiKey ?? ''
        if (cropping.source === 'draft') {
          replaceDraftAttachment(sessionId, cropping.id, cropped, apiKey)
        } else if (cropping.source === 'added') {
          replaceEditAdded(cropping.id, cropped, apiKey)
        } else {
          cropEditKept(cropping.id, cropped, apiKey)
        }
      }
      setCropping(null)
    },
    [cropping, sessionId]
  )
  const dragging = useFileDrop(acceptFiles)

  // 进入编辑时把焦点交给输入框（手机上同时拉起键盘）；离开会话则丢弃这次编辑
  useEffect(() => {
    if (editing) {
      textareaRef.current?.focus({ preventScroll: true })
    }
  }, [editing])
  useEffect(
    () => () => {
      if (useEditDraft.getState().target?.sessionId === sessionId) {
        cancelEdit()
      }
    },
    [sessionId]
  )

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput((transcript) => {
    const textarea = textareaRef.current
    const editingNow = useEditDraft.getState().target?.sessionId === sessionId
    const current = editingNow ? useEditDraft.getState().text : getDraft(sessionId).text
    const start = textarea?.selectionStart ?? current.length
    const end = textarea?.selectionEnd ?? current.length
    const next = current.slice(0, start) + transcript + current.slice(end)
    if (editingNow) {
      setEditText(next)
    } else {
      setDraftText(sessionId, next)
    }
    requestAnimationFrame(() => {
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(start + transcript.length, start + transcript.length)
    })
  })

  // 欢迎页导入后会话 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
        }
      }),
    [cancelVoice]
  )

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend =
    !importingHistory && !streaming && voice.status === 'idle' && (editing ? editReady : draftReady)

  const send = () => {
    if (useChatStore.getState().importingHistory || voice.status !== 'idle') {
      return
    }
    if (editing) {
      const target = useEditDraft.getState().target
      const prepared = prepareEdit()
      if (!target || target.sessionId !== sessionId || !prepared) {
        return
      }
      // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的状态。
      if (
        !ensureApiKey() ||
        !editMessage(sessionId, target.messageId, prepared.text, prepared.files, prepared.blobs)
      ) {
        return
      }
      cancelEdit()
      stopReadAloud()
      if (isMobile) {
        textareaRef.current?.blur()
      } else {
        textareaRef.current?.focus()
      }
      return
    }
    if (!prepareDraftMessage(getDraft(sessionId), useUploads.getState().tasks)) {
      return
    }
    if (!ensureApiKey() || !sendMessage(sessionId)) {
      return
    }
    stopReadAloud()
    if (isMobile) {
      textareaRef.current?.blur()
    } else {
      textareaRef.current?.focus()
    }
  }

  return (
    <div
      className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          textareaRef.current?.focus({ preventScroll: true })
        }
      }}
    >
      {editing ? (
        <div className={styles.editHeader}>
          <span className={styles.editTitle}>{t('editInputTitle')}</span>
          <button
            type="button"
            className={styles.editClose}
            aria-label={t('editCancel')}
            onClick={cancelEdit}
          >
            <IconCloseOutline16 />
          </button>
        </div>
      ) : null}
      {editing ? (
        <EditKeptAttachments items={editKept} onRemove={removeKept} onOpen={openKeptCrop} />
      ) : null}
      <DraftAttachments
        items={editing ? editAdded : attachments}
        onRetry={retryFile}
        onRemove={removeFile}
        onCrop={editing ? openAddedCrop : cropFile}
      />
      <ContextNotice sessionId={sessionId} usage={usage} onExplain={() => setExplain(true)} />
      <div className={styles.textareaWrapper}>
        <textarea
          ref={textareaRef}
          className={clsx(styles.textarea, recording && isMobile && styles.textareaHidden)}
          placeholder={editing ? '' : t('chatInputPlaceholderChat')}
          rows={2}
          // 移动端不自动聚焦，避免一打开就弹出键盘；进入编辑时由上面的 effect 聚焦
          autoFocus={!isMobile}
          disabled={importingHistory}
          value={value}
          onChange={(event) => changeText(event.target.value)}
          onMouseDown={(event) => {
            // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
            if (isMobile && event.button === 0 && document.activeElement !== event.currentTarget) {
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && editing) {
              event.preventDefault()
              cancelEdit()
              return
            }
            // 手机软键盘的回车键要换行，发送交给发送按钮；只有实体键盘才回车发送。
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              !softKeyboard
            ) {
              event.preventDefault()
              send()
            }
          }}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files)
            if (files.length > 0) {
              event.preventDefault()
              acceptFiles(files)
            }
          }}
        />
        {recording && isMobile ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
        <div className={styles.mirror} aria-hidden>
          {`${value}\n`}
        </div>
      </div>
      <div className={styles.functionRow}>
        {/* 深度思考 / 智能搜索开关，tooltip 在按钮上方 */}
        <div ref={togglesRef} className={styles.toggles}>
          <Tooltip content={t('deactivatedThinkTooltip')}>
            <button
              type="button"
              className={clsx(styles.toggle, thinking && styles.selected)}
              aria-label={t('thinkingSwitch')}
              aria-pressed={thinking}
              onClick={() => setThinking(!thinking)}
            >
              <IconThinkOutline14 />
              <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
            </button>
          </Tooltip>
          <Tooltip content={t('deactivatedSearchTooltip')}>
            <button
              type="button"
              className={clsx(styles.toggle, search && styles.selected)}
              aria-label={t('search')}
              aria-pressed={search}
              onClick={() => setSearch(!search)}
            >
              <IconGlobeLanguageOutline14 />
              <span className={styles.toggleLabel}>{t('search')}</span>
            </button>
          </Tooltip>
        </div>
        <div className={styles.right}>
          {sessionId === null ? null : (
            <ContextMeter usage={usage} onExplain={() => setExplain(true)} />
          )}
          <VoiceButton
            status={voice.status}
            disabled={!voice.available}
            seconds={voice.seconds}
            onClick={() => {
              if (
                voice.status !== 'idle' ||
                (!useChatStore.getState().importingHistory && ensureApiKey())
              ) {
                void voice.toggle()
              }
            }}
          />
          <IconButton
            size="m"
            tone="primary"
            icon={<IconPaperclipOutline16 />}
            tooltip={t('uploadFile')}
            disabled={importingHistory}
            onClick={() => ensureApiKey() && fileInputRef.current?.click()}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            accept={ACCEPT}
            onChange={(event) => {
              acceptFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          {streaming && sessionId ? (
            <button
              type="button"
              className={styles.sendButton}
              aria-label={t('chatInputStopButtonTooltip')}
              onClick={() => {
                stopReadAloud()
                stopReply(sessionId)
              }}
            >
              <IconStopFill16 />
            </button>
          ) : (
            <button
              type="button"
              className={clsx(styles.sendButton, !canSend && styles.disabled)}
              aria-label={t('send')}
              aria-disabled={!canSend}
              onClick={send}
            >
              <IconSendOutline16 />
            </button>
          )}
        </div>
      </div>
      {explain ? <ContextCard usage={usage} onClose={() => setExplain(false)} /> : null}
      {cropping ? (
        <ImageCropDialog
          file={cropping.file}
          previewUrl={cropping.url}
          onCancel={() => setCropping(null)}
          onConfirm={confirmCrop}
        />
      ) : null}
      {dragging ? <DragMask /> : null}
    </div>
  )
}

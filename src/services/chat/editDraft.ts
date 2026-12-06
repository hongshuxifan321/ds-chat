import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { createId } from '../../utils/id.js'
import {
  cancelUpload,
  isImage,
  resolveMimeType,
  uploadAttachment,
  useUploads,
  validateFiles,
  MAX_COUNT,
  MAX_DOCUMENTS,
  MAX_IMAGES,
} from '../attachments.js'
import type { DraftAttachment } from './drafts.js'
import type { FileAttachment } from './types.js'

/** 正在编辑的提问：同一时刻只有一条 */
type EditTarget = { sessionId: string; messageId: string }

type EditState = {
  target: EditTarget | null
  text: string
  /** 原消息里保留的附件：已经上传过，删掉即从新提问里去掉 */
  kept: FileAttachment[]
  /** 编辑时新加的附件：与草稿共用同一套上传任务 */
  added: DraftAttachment[]
}

/**
 * 编辑已发送的提问。编辑器借用底部输入框的位置（不再在消息流里长出一个输入框），
 * 但文字与附件独立存放：草稿里没发出去的内容在编辑期间保持不动。
 */
export const useEditDraft = create<EditState>(() => ({
  target: null,
  text: '',
  kept: [],
  added: [],
}))

const upload = (attachment: DraftAttachment, apiKey: string) => {
  // 上传任务负责记录错误，面板里的附件卡片展示失败及重试入口。
  void uploadAttachment(
    apiKey,
    attachment.id,
    attachment.file,
    attachment.file.name,
    resolveMimeType(attachment.file)
  ).catch(() => {})
}

/** 进入编辑：把原问题交进来，保持气泡不动、编辑器落到输入框 */
export const startEdit = (
  sessionId: string,
  messageId: string,
  text: string,
  files: FileAttachment[]
) => {
  cancelEdit()
  useEditDraft.setState({ target: { sessionId, messageId }, text, kept: files, added: [] })
}

export const cancelEdit = () => {
  useEditDraft.getState().added.forEach((item) => cancelUpload(item.id))
  useEditDraft.setState({ target: null, text: '', kept: [], added: [] })
}

export const setEditText = (text: string) => useEditDraft.setState({ text })

/** 编辑态新增附件：校验把保留的附件也算进总数与文档 / 图片配额 */
export const addEditFiles = (files: File[], apiKey: string): TranslationMessage | null => {
  const { kept, added } = useEditDraft.getState()
  if (files.length === 0) {
    return null
  }
  const error = validateFiles(files, added.map((item) => item.file))
  if (error) {
    return error
  }
  const keptDocuments = kept.filter((file) => !file.isImage).length
  const addedDocuments = added.filter((item) => !item.isImage).length
  const incomingDocuments = files.filter((file) => !isImage(resolveMimeType(file))).length
  if (kept.length + added.length + files.length > MAX_COUNT) {
    return { key: 'uploadMaxFiles', params: { count: MAX_COUNT } }
  }
  if (keptDocuments + addedDocuments + incomingDocuments > MAX_DOCUMENTS) {
    return { key: 'uploadMaxDocuments', params: { count: MAX_DOCUMENTS } }
  }
  const images = kept.length + added.length - keptDocuments - addedDocuments
  if (images + files.length - incomingDocuments > MAX_IMAGES) {
    return { key: 'uploadMaxImages', params: { count: MAX_IMAGES } }
  }
  const appended = files.map(
    (file): DraftAttachment => ({
      id: createId(),
      file,
      isImage: isImage(resolveMimeType(file)),
    })
  )
  useEditDraft.setState((state) => ({ added: [...state.added, ...appended] }))
  appended.forEach((attachment) => upload(attachment, apiKey))
  return null
}

export const removeEditAdded = (id: string) => {
  cancelUpload(id)
  useEditDraft.setState((state) => ({ added: state.added.filter((item) => item.id !== id) }))
}

export const retryEditAdded = (id: string, apiKey: string) => {
  const item = useEditDraft.getState().added.find((attachment) => attachment.id === id)
  if (item) {
    upload(item, apiKey)
  }
}

/**
 * 裁剪后用新图替换编辑态里的新附件。
 * 换新 id 的理由与草稿一致：旧上传若刚好在收尾，回调会把旧 serverId 写回新任务。
 */
export const replaceEditAdded = (id: string, file: File, apiKey: string) => {
  const previous = useEditDraft.getState().added.find((item) => item.id === id)
  if (!previous) {
    return
  }
  cancelUpload(previous.id)
  const replaced: DraftAttachment = {
    id: createId(),
    file,
    isImage: isImage(resolveMimeType(file)),
  }
  useEditDraft.setState((state) => ({
    added: state.added.map((item) => (item.id === id ? replaced : item)),
  }))
  upload(replaced, apiKey)
}

/** 删除原消息里的某个附件：只是从这次编辑里去掉了，旧分支仍保留 */
export const removeEditKept = (id: string) => {
  useEditDraft.setState((state) => ({ kept: state.kept.filter((file) => file.id !== id) }))
}

/**
 * 裁剪原消息里的图片：没有本地原件可复用，裁剪结果按新附件重新上传，
 * 因此从「保留」挪到「新增」——上传进度、失败重试都沿用新附件那一套。
 */
export const cropEditKept = (id: string, file: File, apiKey: string) => {
  const previous = useEditDraft.getState().kept.find((item) => item.id === id)
  if (!previous) {
    return
  }
  const replaced: DraftAttachment = {
    id: createId(),
    file,
    isImage: isImage(resolveMimeType(file)),
  }
  useEditDraft.setState((state) => ({
    kept: state.kept.filter((item) => item.id !== id),
    added: [...state.added, replaced],
  }))
  upload(replaced, apiKey)
}

export type PreparedEdit = {
  text: string
  files: FileAttachment[]
  blobs: { id: string; blob: Blob }[]
}

/** 与草稿的 prepareDraftMessage 同义：有内容且新附件全部上传成功才可发送 */
export const prepareEdit = (): PreparedEdit | null => {
  const { text, kept, added } = useEditDraft.getState()
  const trimmed = text.trim()
  const tasks = useUploads.getState().tasks
  const files: FileAttachment[] = [...kept]
  const blobs: { id: string; blob: Blob }[] = []
  for (const item of added) {
    const task = tasks[item.id]
    if (task?.status !== 'done' || !task.serverId) {
      return null
    }
    files.push({
      id: item.id,
      serverId: task.serverId,
      imageSizeChecked: item.isImage,
      name: item.file.name,
      size: item.file.size,
      isImage: item.isImage,
      mimeType: resolveMimeType(item.file),
    })
    blobs.push({ id: item.id, blob: item.file })
  }
  if (!trimmed && files.length === 0) {
    return null
  }
  return { text: trimmed, files, blobs }
}

import { useTranslate } from '../../i18n/index.js'
import type { FileAttachment } from '../../services/chat/types.js'
import { IconCloseFill14 } from '../base/icons.js'
import { FileCard } from '../files/FileCard.js'
import { useFileView } from '../files/useFileView.js'
import styles from './ChatInput.module.css'

/**
 * 编辑提问时保留的原附件：缩略图直接读本机 IndexedDB（useFileView 认 id），
 * 不重新上传，删掉只是从这次编辑的新提问里去掉；点图片可以放大、再裁剪。
 */
export const EditKeptAttachments = ({
  items,
  onRemove,
  onOpen,
}: {
  items: FileAttachment[]
  onRemove: (id: string) => void
  onOpen: (id: string) => void
}) => {
  if (items.length === 0) {
    return null
  }
  return (
    <div className={styles.attachments}>
      {items.map((item) => (
        <KeptItem
          key={item.id}
          item={item}
          onRemove={() => onRemove(item.id)}
          onOpen={() => onOpen(item.id)}
        />
      ))}
    </div>
  )
}

const KeptItem = ({
  item,
  onRemove,
  onOpen,
}: {
  item: FileAttachment
  onRemove: () => void
  onOpen: () => void
}) => {
  const t = useTranslate()
  const { image, url, link } = useFileView(item.id, item.name)
  return image && url !== null ? (
    <div className={styles.attachment} title={item.name}>
      <button
        type="button"
        className={styles.cropTarget}
        aria-label={t('cropImage')}
        onClick={onOpen}
      >
        {url ? <img src={url} alt={item.name} /> : null}
      </button>
      <button type="button" className={styles.remove} aria-label={t('delete')} onClick={onRemove}>
        <IconCloseFill14 />
      </button>
    </div>
  ) : (
    <FileCard name={item.name} size={item.size} status="done" link={link} onRemove={onRemove} />
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronRight,
  Download,
  FileImage,
  FilePlus2,
  FileText,
  File as FileIcon,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type { AppProps } from '../../types'
import { usePersistedState } from '../../core/usePersistedState'
import { useStorage } from '../../core/storage/StorageContext'
import { StorageGate } from '../../core/StorageGate'
import { useNotify } from '../../core/notify/NotifyContext'
import { toStorageError } from '../../core/storage/errors'
import {
  children,
  findByName,
  initialFs,
  makeId,
  pathOf,
  removeNode,
  renameNode,
  ROOT_ID,
  uniqueName,
  validateName,
  type FsNode,
} from './fs.service'

/** Limite por arquivo enviado (caracteres). Acima disso o navegador/armazenamento gratuito não comporta. */
const MAX_FILE_CHARS = 2_000_000

function iconFor(n: FsNode) {
  if (n.type === 'folder') return <Folder size={30} />
  if (n.mime?.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(n.name))
    return <FileImage size={30} />
  if (/\.txt$|\.md$|\.json$|\.csv$|\.log$|\.(js|ts|css|html)$/i.test(n.name)) return <FileText size={30} />
  return <FileIcon size={30} />
}

function readFileContent(f: File): Promise<string> {
  const isText =
    f.type.startsWith('text/') || /\.(txt|md|json|csv|log|js|ts|css|html|xml)$/i.test(f.name)
  if (isText) return f.text()
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('Falha ao ler o arquivo'))
    reader.readAsDataURL(f)
  })
}

export default function FilesApp({ payload }: AppProps) {
  const [nodes, setNodes, nodesReady] = usePersistedState<FsNode[]>('fs.nodes', initialFs)
  const [cwd, setCwdState, cwdReady] = usePersistedState<string>('fs.cwd', () => ROOT_ID)
  const storage = useStorage()
  const notify = useNotify()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [editingFile, setEditingFile] = useState<FsNode | null>(null)
  const [dirty, setDirty] = useState(false)
  const draftRef = useRef('')
  const savedContentRef = useRef('')
  const editingIdRef = useRef<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const ready = nodesReady && cwdReady
  const cwdValid = nodes.some((n) => n.id === cwd) ? cwd : ROOT_ID

  // Corrige navegação persistida quando a pasta atual foi excluída (aqui ou no Terminal).
  useEffect(() => {
    if (ready && cwd !== cwdValid) setCwdState(cwdValid)
  }, [ready, cwd, cwdValid, setCwdState])

  // Fechar a janela com edição não salva NÃO descarta o rascunho: ele é
  // entregue ao armazenamento (que grava mesmo após o componente sumir).
  useEffect(() => {
    return () => {
      const id = editingIdRef.current
      if (id && draftRef.current !== savedContentRef.current) {
        setNodes((prev) =>
          (prev ?? []).map((n) =>
            n.id === id ? { ...n, content: draftRef.current, updatedAt: Date.now() } : n,
          ),
        )
      }
    }
  }, [setNodes])

  const items = useMemo(
    () =>
      children(nodes, cwdValid).filter(
        (n) => !filter.trim() || n.name.toLowerCase().includes(filter.toLowerCase()),
      ),
    [nodes, cwdValid, filter],
  )
  const breadcrumb = pathOf(nodes, cwdValid)
  const selected = nodes.find((n) => n.id === selectedId) ?? null

  useEffect(() => {
    if (!ready || !payload) return
    if (typeof payload.folderId === 'string') setCwdState(payload.folderId)
    if (typeof payload.fileId === 'string') {
      const f = nodes.find((n) => n.id === payload.fileId)
      if (f && f.type === 'file') openEditor(f)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, ready])

  function setCwd(id: string) {
    setCwdState(id)
    setSelectedId(null)
  }

  function newFolder() {
    const base = uniqueName(nodes, cwdValid, 'Nova pasta')
    const node: FsNode = {
      id: makeId(),
      parentId: cwdValid,
      name: base,
      type: 'folder',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    setNodes((prev) => {
      const list = prev ?? []
      return [...list, { ...node, name: uniqueName(list, cwdValid, base) }]
    })
    notify.notify({ kind: 'success', title: 'Pasta criada', body: base })
  }

  function newFile() {
    const base = uniqueName(nodes, cwdValid, 'sem-titulo.txt')
    const node: FsNode = {
      id: makeId(),
      parentId: cwdValid,
      name: base,
      type: 'file',
      mime: 'text/plain',
      content: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    setNodes((prev) => [...(prev ?? []), node])
    notify.notify({ kind: 'info', title: 'Novo arquivo', body: 'Editor aberto para digitação.' })
    openEditor(node)
  }

  function removeSelected() {
    if (!selected || selected.id === ROOT_ID) return
    if (!window.confirm(`Excluir "${selected.name}" e todo o conteúdo dentro?`)) return
    setNodes((prev) => removeNode(prev ?? [], selected.id))
    setSelectedId(null)
    notify.notify({ kind: 'warn', title: 'Item excluído', body: selected.name })
  }

  function renameSelected() {
    if (!selected) return
    const name = window.prompt('Novo nome:', selected.name)
    if (name === null) return
    const trimmed = name.trim()
    const err = validateName(trimmed)
    if (err) {
      notify.notify({ kind: 'error', title: 'Nome inválido', body: err })
      return
    }
    if (trimmed === selected.name) return
    const clash = findByName(nodes, cwdValid, trimmed)
    if (clash && clash.id !== selected.id) {
      notify.notify({ kind: 'error', title: 'Nome duplicado', body: 'Já existe um item com este nome.' })
      return
    }
    setNodes((prev) => renameNode(prev ?? [], selected.id, trimmed))
  }

  function openItem(n: FsNode) {
    setSelectedId(n.id)
    if (n.type === 'folder') {
      setCwd(n.id)
    } else {
      openEditor(n)
    }
  }

  function openEditor(n: FsNode) {
    draftRef.current = n.content ?? ''
    savedContentRef.current = n.content ?? ''
    editingIdRef.current = n.id
    setDirty(false)
    setEditingFile(n)
  }

  function closeEditor(force = false) {
    if (!force && dirty && !window.confirm('Descartar as alterações não salvas deste arquivo?')) return
    if (force) {
      // impede que o flush de desmontagem grave o rascunho descartado
      savedContentRef.current = draftRef.current
    }
    editingIdRef.current = null
    setDirty(false)
    setEditingFile(null)
  }

  async function saveEditor() {
    if (!editingFile) return
    const id = editingFile.id
    const content = draftRef.current
    let existed = true
    setNodes((prev) => {
      const list = prev ?? []
      if (!list.some((n) => n.id === id)) {
        existed = false
        return prev
      }
      return list.map((n) => (n.id === id ? { ...n, content, updatedAt: Date.now() } : n))
    })
    if (!existed) {
      notify.notify({ kind: 'error', title: 'Arquivo não existe mais', body: 'Ele foi excluído em outra janela.' })
      closeEditor(true)
      return
    }
    savedContentRef.current = content
    setDirty(false)
    setEditingFile((f) => (f ? { ...f, content } : f))
    try {
      // Confirmação real: só avisa "salvo" depois que o armazenamento confirmou.
      await storage.whenSaved('fs.nodes')
      notify.notify({ kind: 'success', title: 'Arquivo salvo', body: editingFile.name })
    } catch (e) {
      notify.notify({ kind: 'error', title: 'Arquivo NÃO foi salvo', body: toStorageError(e).message })
    }
  }

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files || files.length === 0) return
    const added: { baseName: string; node: FsNode }[] = []
    const skipped: string[] = []
    for (const f of Array.from(files)) {
      try {
        const content = await readFileContent(f)
        if (content.length > MAX_FILE_CHARS) {
          skipped.push(`${f.name} (${Math.round(content.length / 1000)} mil caracteres; limite ${MAX_FILE_CHARS / 1_000_000} milhões)`)
          continue
        }
        added.push({
          baseName: f.name,
          node: {
            id: makeId(),
            parentId: cwdValid,
            name: f.name,
            type: 'file',
            mime: f.type || 'application/octet-stream',
            content,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          },
        })
      } catch {
        skipped.push(`${f.name} (não foi possível ler o arquivo)`)
      }
    }
    if (added.length > 0) {
      setNodes((prev) => {
        const next = [...(prev ?? [])]
        for (const a of added) {
          // Nome único calculado sobre a lista já acumulada: dois arquivos com o
          // mesmo nome no mesmo envio não colidem.
          const name = uniqueName(next, cwdValid, a.baseName)
          next.push({ ...a.node, name })
        }
        return next
      })
      notify.notify({ kind: 'success', title: 'Upload concluído', body: `${added.length} arquivo(s) na pasta atual.` })
    }
    if (skipped.length > 0) {
      notify.notify({ kind: 'warn', title: `${skipped.length} arquivo(s) ignorado(s)`, body: skipped.join(' · ') })
    }
    e.target.value = ''
  }

  async function downloadSelected() {
    if (!selected || !selected.content) return
    const blob = selected.content.startsWith('data:')
      ? await (await fetch(selected.content)).blob()
      : new Blob([selected.content], { type: selected.mime || 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = selected.name
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!ready) return <StorageGate keys={['fs.nodes', 'fs.cwd']} />

  const editing = editingFile ? nodes.find((n) => n.id === editingFile.id) ?? editingFile : null
  const editingIsImage = editing?.content?.startsWith('data:image/') ?? false

  if (editing) {
    return (
      <div className="nx-app">
        <div className="nx-app-toolbar">
          <button className="nx-btn nx-btn-sm" onClick={() => closeEditor()}>
            <X size={14} /> Voltar
          </button>
          <strong style={{ fontSize: 13 }}>{editing.name}</strong>
          {dirty && <span className="nx-badge nx-badge-dirty">alterações não salvas</span>}
          <span style={{ flex: 1 }} />
          <button className="nx-btn nx-btn-sm nx-btn-primary" onClick={() => void saveEditor()}>
            <Save size={14} /> Salvar
          </button>
        </div>
        <div className="nx-fs-editor">
          {editingIsImage ? (
            <div style={{ padding: 16, textAlign: 'center' }}>
              <img
                src={editing.content}
                alt={editing.name}
                style={{ maxWidth: '100%', maxHeight: 360, borderRadius: 10 }}
              />
              <div style={{ marginTop: 10, color: 'var(--text-dim)', fontSize: 12 }}>{editing.name}</div>
            </div>
          ) : (
            <textarea
              key={editing.id}
              defaultValue={editing.content ?? ''}
              onChange={(e) => {
                draftRef.current = e.target.value
                setDirty(e.target.value !== savedContentRef.current)
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault()
                  void saveEditor()
                }
              }}
              spellCheck={false}
            />
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="nx-app">
      <div className="nx-app-toolbar">
        <button className="nx-btn nx-btn-sm" onClick={newFolder} title="Nova pasta">
          <FolderPlus size={14} /> Nova pasta
        </button>
        <button className="nx-btn nx-btn-sm" onClick={newFile} title="Novo arquivo de texto">
          <FilePlus2 size={14} /> Novo arquivo
        </button>
        <button className="nx-btn nx-btn-sm" onClick={() => fileInput.current?.click()}>
          <Upload size={14} /> Enviar
        </button>
        <button
          className="nx-btn nx-btn-sm"
          onClick={downloadSelected}
          disabled={!selected || selected.type !== 'file'}
        >
          <Download size={14} /> Baixar
        </button>
        <button className="nx-btn nx-btn-sm" onClick={renameSelected} disabled={!selected}>
          <Pencil size={14} /> Renomear
        </button>
        <button
          className="nx-btn nx-btn-sm nx-btn-danger"
          onClick={removeSelected}
          disabled={!selected || selected.id === ROOT_ID}
        >
          <Trash2 size={14} /> Excluir
        </button>
        <input ref={fileInput} type="file" multiple hidden onChange={onUpload} />
        <span style={{ flex: 1 }} />
        <div style={{ position: 'relative' }}>
          <Search size={13} style={{ position: 'absolute', left: 9, top: 8, opacity: 0.6 }} />
          <input
            className="nx-input"
            style={{ width: 190, paddingLeft: 28 }}
            placeholder="Buscar nesta pasta…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>
      <div className="nx-app-toolbar" style={{ borderBottom: 'none', paddingBottom: 2 }}>
        <div className="nx-crumbs">
          {breadcrumb.map((b, i) => (
            <span key={b.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {i > 0 && <ChevronRight size={12} />}
              <button onClick={() => setCwd(b.id)}>{b.name}</button>
            </span>
          ))}
        </div>
        <span className="nx-badge">{items.length} item(ns)</span>
      </div>
      <div className="nx-app-body">
        {items.length === 0 ? (
          <div className="nx-empty" style={{ flex: 1 }}>
            <FolderOpen size={34} style={{ opacity: 0.5, marginBottom: 10 }} />
            Pasta vazia. Use “Nova pasta”, “Novo arquivo” ou “Enviar”.
          </div>
        ) : (
          <div className="nx-fs-grid">
            {items.map((n) => (
              <div
                key={n.id}
                className={`nx-fs-item ${selectedId === n.id ? 'sel' : ''}`}
                onClick={() => setSelectedId(n.id)}
                onDoubleClick={() => openItem(n)}
                title={n.name}
              >
                <span className="ic">{iconFor(n)}</span>
                <span className="nm">{n.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

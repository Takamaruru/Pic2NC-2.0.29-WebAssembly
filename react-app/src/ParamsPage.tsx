import { useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { type FileType, type GrayImage, type NcParams } from './pic2nc'
import { usePic2NcContext } from './Pic2NcContext'
import GrayCanvas from './GrayCanvas'

const FORMATS: [FileType, string][] = [
  ['.nc', 'Gコード'],
  ['.ncd', 'Gコード'],
  ['.dxf', 'CAD図面'],
  ['.stl', '3Dモデル'],
]

type NumberKey = { [K in keyof NcParams]: NcParams[K] extends number ? K : never }[keyof NcParams]

// 負の値を入力することがある項目
const SIGNED_KEYS: NumberKey[] = ['cuttingDepth', 'offsetX', 'offsetY', 'offsetZ']

export default function ParamsPage() {
  const navigate = useNavigate()
  const { params, setParams, preview, progress, generate } = usePic2NcContext()

  const update = (patch: Partial<NcParams>) => setParams({ ...params, ...patch })
  const field = (key: NumberKey, label: string, step: number, unit?: string) => (
    <NumberField
      name={key}
      label={label}
      step={step}
      unit={unit}
      signed={SIGNED_KEYS.includes(key)}
      value={params[key]}
      onChange={(value) => update({ [key]: value })}
    />
  )

  async function handleGenerate() {
    const ok = await generate()
    if (ok) navigate('/result')
  }

  const isStl = params.fileType === '.stl'

  return (
    <div className="params-layout">
      <div className="panel groups">
        <Group title="出力形式">
          <div className="formats">
            {FORMATS.map(([type, description]) => (
              <label key={type} className="format">
                <input
                  type="radio"
                  name="fileType"
                  className="visually-hidden"
                  checked={params.fileType === type}
                  onChange={() => update({ fileType: type })}
                />
                <strong>{type}</strong>
                <span>{description}</span>
              </label>
            ))}
          </div>
        </Group>

        <Group title="加工サイズ">
          <div className="fields">
            {field('workWidth', '幅', 1, 'mm')}
            {field('workHeight', '高さ', 1, 'mm')}
            {isStl && field('stlHeight', '厚み（STL高さ）', 0.1, 'mm')}
          </div>
        </Group>

        <Group title="切削条件">
          <div className="fields">
            {field('spindleSpeed', '主軸回転数', 100, 'rpm')}
            {field('feedRate', '送り速度', 10, 'mm/min')}
            {field('cuttingDepth', '切削深さ', 0.1, 'mm')}
            {field('retractHeight', 'リトラクト', 0.1, 'mm')}
          </div>
        </Group>

        <Group title="原点オフセット">
          <div className="fields thirds">
            {field('offsetX', 'X', 0.1, 'mm')}
            {field('offsetY', 'Y', 0.1, 'mm')}
            {field('offsetZ', 'Z', 0.1, 'mm')}
          </div>
        </Group>

        {/* 工具径補正・工具半径・ピックフィードは，Qt版と同じくポケット加工のときだけ有効 */}
        <Group title="ポケット加工">
          <Switch
            label="輪郭の内側も削る"
            checked={params.enablePocketMilling}
            disabled={isStl}
            onChange={(v) => update({ enablePocketMilling: v })}
          />
          {isStl && <p className="hint">STL出力では使いません</p>}
          {params.enablePocketMilling && !isStl && (
            <>
              <Switch
                label="工具径補正"
                checked={params.enableCutterCompensation}
                onChange={(v) => update({ enableCutterCompensation: v })}
              />
              <div className="fields">
                {field('pickfeed', 'ピックフィード', 0.01, 'mm')}
                {params.enableCutterCompensation && field('cutterR', '工具半径', 0.1, 'mm')}
              </div>
            </>
          )}
        </Group>

        <Group title="経路の簡略化">
          <div className="fields">
            {field('tolerance', 'トレランス', 0.1)}
            {field('numOfIgnore', '無視する点数', 1, '点')}
          </div>
        </Group>
      </div>

      <aside className="panel summary">
        <h2 className="panel-title">加工イメージ</h2>
        {preview ? (
          <WorkPreview image={preview.processed} width={params.workWidth} height={params.workHeight} />
        ) : (
          <div className="summary-empty">
            <p>画像を開くと、加工範囲への収まり方を確認できます。</p>
            <button type="button" onClick={() => navigate('/')}>画像を開く</button>
          </div>
        )}
        <div className="actions">
          <button
            type="button"
            className="primary generate"
            disabled={!preview || progress !== null}
            style={{ '--progress': (progress ?? 0) / 100 } as CSSProperties}
            onClick={handleGenerate}
          >
            <span>{progress !== null ? `生成中… ${progress}%` : 'NCデータを生成'}</span>
          </button>
          <button type="button" onClick={() => navigate('/')}>戻る</button>
        </div>
      </aside>
    </div>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return (
    <div className="group" role="group" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <div className="group-body">{children}</div>
    </div>
  )
}

function NumberField({ name, label, step, unit, signed, value, onChange }: {
  name: string
  label: string
  step: number
  unit?: string
  signed: boolean
  value: number
  onChange: (value: number) => void
}) {
  // 入力途中の文字列．「-」だけの状態などを数値に直すと，打った文字が消えてしまう
  const [draft, setDraft] = useState<string | null>(null)
  const initial = useRef(value)

  return (
    <label className="field">
      <span>{label}</span>
      <span className="field-box">
        <input
          type="number"
          // スマホでは大きなテンキーを出す．テンキーには「-」がないので，負の値を使う項目は除く
          inputMode={signed ? undefined : 'decimal'}
          name={name}
          step={step}
          value={draft ?? value}
          onFocus={() => {
            initial.current = value
          }}
          onChange={(e) => {
            const text = e.target.value
            setDraft(text)
            // 空欄や入力途中のあいだは，編集前の値を使う
            onChange(text === '' ? initial.current : Number(text))
          }}
          onBlur={() => setDraft(null)}
        />
        {unit && <span className="unit">{unit}</span>}
      </span>
    </label>
  )
}

function Switch({ label, checked, disabled, onChange }: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  )
}

/** 加工範囲 (幅×高さ) に画像がどう収まるかを，寸法線付きで表示する */
function WorkPreview({ image, width, height }: { image: GrayImage; width: number; height: number }) {
  if (!(width > 0 && height > 0)) {
    return (
      <div className="summary-empty">
        <p>加工サイズの幅と高さに、0より大きい値を入力してください。</p>
      </div>
    )
  }

  // C++側 (NcData) と同じく，縦横比を保って加工範囲の左上に合わせる
  const scale = Math.min(width / image.width, height / image.height)
  const imageW = image.width * scale
  const imageH = image.height * scale

  return (
    <>
      <div className="work-area">
        <div className="work-fit" style={{ '--ar': width / height } as CSSProperties}>
          <span className="dim dim-x"><b>{width}</b></span>
          <span className="dim dim-y"><b>{height}</b></span>
          <div className="plate work-plate">
            <GrayCanvas
              image={image}
              style={{ width: `${(imageW / width) * 100}%`, height: `${(imageH / height) * 100}%` }}
            />
          </div>
        </div>
      </div>
      <p className="hint">画像の仕上がり {imageW.toFixed(1)} × {imageH.toFixed(1)} mm</p>
    </>
  )
}

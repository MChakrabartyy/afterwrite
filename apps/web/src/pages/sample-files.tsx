import { Link } from 'wouter'
import example from '../home.json'
import { SAMPLES } from '../samples.ts'
import { Strip, type Mark } from '../ui.tsx'

export function SampleStrip({ file, label = '' }: { file: string; label?: string }) {
  const sample = example.files.find((f) => f.file === file)!
  return <Strip size={sample.size} marks={sample.marks as Mark[]} label={label} />
}

/** The example files, each drawn from its own bytes. */
export const SampleFiles = () => (
  <ul className="sample-files">
    {example.files.map((f) => (
      <li key={f.file}>
        <Link href={`/open?sample=${f.file}`}>
          <span className="file-name"><b>{f.file}</b>{f.title}</span>
          <SampleStrip file={f.file} />
          <span>{SAMPLES.find((s) => s.file === f.file)!.story}. {f.headline}</span>
        </Link>
      </li>
    ))}
  </ul>
)

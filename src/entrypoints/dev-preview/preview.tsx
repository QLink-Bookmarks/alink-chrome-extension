import { Bookmark } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { FolderSelect, type FolderOption } from '@/components/ui/folder-select';
import { Input } from '@/components/ui/input';
import { ACCENT_OPTIONS, type AccentName } from '@/lib/theme/accents.generated';
import type { ThemeMode } from '@/lib/theme/theme';
import { ThemeProvider } from '@/providers/theme-provider';
import { MatePreview } from './mate-preview';

const buttonVariants = [
  'default',
  'primary',
  'outline',
  'secondary',
  'ghost',
  'destructive',
  'link',
] as const;
const buttonSizes = ['xs', 'sm', 'default', 'lg', 'icon'] as const;
const inputSizes = ['sm', 'md', 'lg'] as const;
const folders = [
  { id: 'work', name: '업무' },
  { id: 'reading', name: '읽을거리' },
  { id: 'ideas', name: '아이디어' },
];
const longName = '익스텐션에서 나중에 다시 읽을 자료를 정리하는 아주 긴 폴더 이름';
const manyFolders = Array.from({ length: 50 }, (_, index) => ({
  id: String(index),
  name: `폴더 ${index + 1}`,
}));
const accentLabels = { gray: '회색', pink: '핑크', blue: '블루' };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="grid gap-4 rounded-xl border border-border bg-card p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function ButtonSamples() {
  const [clicks, setClicks] = useState(0);
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="py-2 pr-4" scope="col">
                변형
              </th>
              {buttonSizes.map((size) => (
                <th className="p-2" key={size} scope="col">
                  {size}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {buttonVariants.map((variant) => (
              <tr className="border-b border-border last:border-0" key={variant}>
                <th className="py-2 pr-4 font-medium" scope="row">
                  {variant}
                </th>
                {buttonSizes.map((size) => (
                  <td key={size} className="p-2">
                    <div className="flex items-center gap-2">
                      {[false, true].map((disabled) => (
                        <Button
                          key={String(disabled)}
                          aria-label={`${variant} ${size} ${disabled ? '비활성' : '기본'}`}
                          variant={variant}
                          size={size}
                          disabled={disabled}
                          onClick={() => setClicks((current) => current + 1)}
                        >
                          {size === 'icon' ? <Bookmark aria-hidden /> : '버튼'}
                        </Button>
                      ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <output className="text-muted-foreground" aria-label="클릭 횟수">
        {clicks}
      </output>
    </>
  );
}

function InputSamples() {
  return (
    <>
      <div className="grid grid-cols-[auto_repeat(4,minmax(0,1fr))] items-center gap-3">
        <span />
        {['빈 값', '값 있음', '오류', '비활성'].map((state) => (
          <span key={state} className="text-muted-foreground">
            {state}
          </span>
        ))}
        {inputSizes.map((size) => (
          <Fragment key={size}>
            <span>{size}</span>
            <Input size={size} aria-label={`${size} 빈 값`} placeholder="내용을 입력하세요" />
            <Input size={size} aria-label={`${size} 값 있음`} defaultValue="저장할 링크" />
            <Input size={size} aria-label={`${size} 오류`} defaultValue="잘못된 값" aria-invalid />
            <Input
              size={size}
              aria-label={`${size} 비활성`}
              defaultValue="편집할 수 없음"
              disabled
            />
          </Fragment>
        ))}
      </div>
      <div className="flex gap-4">
        <span className="text-success">성공</span>
        <span className="text-warning">경고</span>
        <span className="text-destructive">위험</span>
      </div>
    </>
  );
}

function FolderSample({
  label,
  options = folders,
  initial = null,
  defaultOpen,
  disabled,
}: {
  label: string;
  options?: readonly FolderOption[];
  initial?: string | null;
  defaultOpen?: boolean;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  const [created, setCreated] = useState<FolderOption[]>([]);
  return (
    <div className={defaultOpen ? 'grid content-start gap-2 pb-28' : 'grid content-start gap-2'}>
      <span className="text-muted-foreground">{label}</span>
      <FolderSelect
        aria-label={label}
        folders={[...options, ...created]}
        placeholder="폴더 선택"
        emptyText="폴더가 없습니다"
        value={value}
        onCreate={async (name) => {
          if ([...options, ...created].some((folder) => folder.name === name)) {
            return { status: 'duplicate' };
          }
          const folder = { id: `demo-${created.length}`, name };
          setCreated([...created, folder]);
          return { status: 'created', folder };
        }}
        onChange={(folder) => setValue(folder.id)}
        defaultOpen={defaultOpen}
        disabled={disabled}
      />
    </div>
  );
}

export function Preview() {
  const [mode, setMode] = useState<ThemeMode>();
  const [accent, setAccent] = useState<AccentName>('gray');

  return (
    <ThemeProvider mode={mode} accent={accent}>
      <header className="sticky top-0 z-20 border-b border-border bg-background">
        <div className="mx-auto flex max-w-[1184px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
          <h1 className="mr-auto text-lg font-semibold">ArcaLinki Mate 미리보기</h1>
          <label className="flex items-center gap-2">
            모드
            <select
              className="h-8 w-24 rounded-md border border-input bg-card px-2"
              value={mode ?? 'system'}
              onChange={(event) =>
                setMode(
                  event.target.value === 'system' ? undefined : (event.target.value as ThemeMode),
                )
              }
            >
              <option value="system">시스템</option>
              <option value="light">라이트</option>
              <option value="dark">다크</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            강조색
            <select
              className="h-8 w-24 rounded-md border border-input bg-card px-2"
              value={accent}
              onChange={(event) => setAccent(event.target.value as AccentName)}
            >
              {ACCENT_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {accentLabels[option]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>
      <main className="mx-auto grid max-w-[1184px] gap-5 px-6 py-5">
        <Section title="버튼">
          <ButtonSamples />
        </Section>
        <Section title="입력">
          <InputSamples />
        </Section>
        <Section title="폴더 선택">
          <div className="grid grid-cols-[repeat(4,minmax(0,1fr))] gap-3">
            <FolderSample label="닫힘" />
            <FolderSample label="선택됨" initial="work" />
            <FolderSample label="열림" defaultOpen />
            <FolderSample label="폴더 0개" options={[]} />
            <FolderSample label="폴더 1개" options={folders.slice(0, 1)} />
            <FolderSample label="폴더 50개" options={manyFolders} />
            <FolderSample
              label="긴 이름"
              initial="long"
              options={[{ id: 'long', name: longName }]}
            />
            <FolderSample label="비활성" disabled />
          </div>
          <p className="w-[90px] text-foreground" data-testid="korean-wrap">
            한글 견본 문장이 단어 단위로 줄을 바꿉니다.
          </p>
        </Section>
        <Section title="메이트">
          <MatePreview accent={accent} />
        </Section>
      </main>
    </ThemeProvider>
  );
}

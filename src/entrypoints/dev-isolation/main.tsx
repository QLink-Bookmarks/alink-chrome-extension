import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ContentScriptContext } from 'wxt/utils/content-script-context';
import { Button } from '@/components/ui/button';
import { FolderSelect } from '@/components/ui/folder-select';
import { Input } from '@/components/ui/input';
import { createArcalinkiShadowRoot } from '@/lib/shadow-root';
import './page.css';

function IsolationSamples() {
  const [value, setValue] = useState<string | null>(null);
  const [folders, setFolders] = useState([
    { id: 'work', name: '업무' },
    { id: 'reading', name: '읽을거리' },
  ]);
  return (
    <section className="pointer-events-auto absolute right-0 top-0 grid w-[280px] gap-4 rounded-xl border border-border bg-card p-4">
      <h2 className="text-lg font-semibold">Shadow DOM</h2>
      <div>
        <Button>버튼</Button>
      </div>
      <Input aria-label="md 빈 값" placeholder="내용을 입력하세요" />
      <FolderSelect
        aria-label="닫힘"
        folders={folders}
        value={value}
        onCreate={async (name) => {
          const folder = { id: `demo-${folders.length}`, name };
          setFolders([...folders, folder]);
          return { status: 'created', folder };
        }}
        onChange={(folder) => setValue(folder.id)}
        placeholder="폴더 선택"
        emptyText="폴더가 없습니다"
      />
      <p className="w-[90px] text-foreground" data-testid="korean-wrap">
        한글 견본 문장이 단어 단위로 줄을 바꿉니다.
      </p>
    </section>
  );
}

function countKeyDowns(id: string, capture: boolean) {
  const output = document.getElementById(id)!;
  let count = 0;
  const handleKeyDown = () => {
    output.textContent = String(++count);
  };
  document.addEventListener('keydown', handleKeyDown, capture);
}

countKeyDowns('capture-count', true);
countKeyDowns('bubble-count', false);
const context = new ContentScriptContext('dev-isolation');
const ui = await createArcalinkiShadowRoot(context, {
  mode: 'open',
  onMount(container) {
    const root = createRoot(container);
    root.render(<IsolationSamples />);
    return root;
  },
  onRemove(root) {
    root?.unmount();
  },
});
ui.mount();

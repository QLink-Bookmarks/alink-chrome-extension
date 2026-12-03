import { QueryProvider } from '@/providers/query-provider';
import { ThemeProvider } from '@/providers/theme-provider';

export function App() {
  return (
    <ThemeProvider>
      <QueryProvider>{null}</QueryProvider>
    </ThemeProvider>
  );
}

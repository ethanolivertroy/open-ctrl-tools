import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { beginOpenRouterLogin, type OpenRouterReturnView } from '@/lib/ai/openrouter-auth';

export function OpenRouterConnect({ returnView }: { returnView: OpenRouterReturnView }) {
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  async function connect() {
    setStarting(true);
    setError('');
    try {
      await beginOpenRouterLogin(returnView);
    } catch {
      setError('Could not start sign-in. Allow site storage in this browser and try again.');
    } finally {
      setStarting(false);
    }
  }
  return (
    <div className="space-y-1">
      <Button type="button" className="min-h-11 w-full" disabled={starting} onClick={connect}>
        {starting ? 'Opening OpenRouter…' : 'Connect OpenRouter'}
      </Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

import { Button } from '@cluster-apps/ui';

/** The Custom plan's action: shown, never clickable (no mailto, no link). */
export function TalkToUsButton() {
  return (
    <Button variant="outlined" color="secondary" fullWidth disabled>
      Talk to us
    </Button>
  );
}

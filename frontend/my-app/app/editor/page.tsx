import { redirect } from 'next/navigation';

/** The timeline editor now lives in the studio, under Assembly → Timeline. */
export default function EditorPage(): never {
  redirect('/studio?view=timeline');
}

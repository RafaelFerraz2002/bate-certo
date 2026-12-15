// Do shadcn/ui (#164): junta as classes do Tailwind de um componente com as de quem o usa; quando
// duas se contradizem (`p-2` e `p-4`), ganha a última.
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}

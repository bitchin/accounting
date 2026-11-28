
export type Task = {
  id: string; title: string; due: string; why: string; ifNot: string;
  action: string; href: string; tone: "urgent" | "soon" | "ok"; amount?: number;
};



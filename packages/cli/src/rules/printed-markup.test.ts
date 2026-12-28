import { expect, it } from 'vitest';
import { runOn } from '../../test/rules.ts';

const script = `<script setup lang="ts">
const { name } = defineProps<{ name: string }>();
const todo = { title: 'a', open: () => true };
</script>
`;
const LINES = script.split('\n').length - 1;

/** The findings in a template of \`body\`: line in the template, column and message. */
async function on(body: string): Promise<string[]> {
  const { diagnostics } = await runOn({
    'src/A.vibe': `${script}<template>\n${body}\n</template>\n`,
  });
  return diagnostics.map(({ code, range, message }) => {
    expect(code).toBe('VIBE8722');
    return `${range.start.line - LINES}:${range.start.character + 1} ${message}`;
  });
}

it('reports code in an attribute that is not bound', async () => {
  expect(
    await on(`<a id="todo-{{ name }}" :title="name">{{ name }}</a>
<p title="Task \${name}">a</p>
<p class="{ done: todo.open() }" style="{ color: 'red' }">b</p>`),
  ).toEqual([
    expect.stringContaining(
      '1:4 The page shows `{{ name }}`. Bind the value: `:id="`todo-${name}`"`',
    ),
    expect.stringContaining(
      '2:4 The page shows `${name}`. Bind the value: `:title="`Task ${name}`"`',
    ),
    expect.stringContaining('3:4 The page shows `{ done: todo.open() }`. Bind it: `:class="…"`'),
    expect.stringContaining('3:34 The page shows'),
  ]);
});

it('reports code in a text', async () => {
  expect(
    await on(`<p>Hello {name}, {todo.title}</p>
<p>{{ name }}}</p>
<p>
  // The title
  {{ todo.title }}
  /* and more */
</p>`),
  ).toEqual([
    expect.stringContaining('1:10 The page shows `{name}`. Write two braces: `{{name}}`'),
    expect.stringContaining('2:14 The page shows a brace after the value. Remove the third brace'),
    expect.stringContaining('4:3 The page shows the comment `// The title`. Write `<!-- … -->`'),
    expect.stringContaining('6:3 The page shows the comment `/* and more */`'),
  ]);
});

it('reports a character that turns the text around, in every file', async () => {
  const { diagnostics } = await runOn({ 'src/a.ts': "export const a = '\u202E x';\n" });
  expect(diagnostics).toMatchObject([
    { code: 'VIBE8722', loc: 'src/a.ts:1:19', message: expect.stringContaining('U+202E') },
  ]);
});

it('leaves out what a page shows on purpose', async () => {
  expect(
    await on(`<!-- // a comment, { name } -->
<p class="a {b" title="{ a }" :class="{ a: name }">Use { other } and { a: 1 }, https://a.test // b</p>
<pre>{name}</pre><code>// {name}</code>
<p v-pre title="{{ name }}">{{ name }} {name}</p>
<p>{{ name }} } {{ \`\${name}\` }}</p>`),
  ).toEqual([]);
});

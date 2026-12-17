import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('./reading.js', import.meta.url), 'utf8');

// Only expose node creation. If a note starts depending on HTML parsing, links
// or network APIs, this small test host cannot silently render it.
function view(sourceText) {
  const make = localName => ({
    localName, childNodes: [],
    append(child) { this.childNodes.push(child); },
    get firstChild() { return this.childNodes[0]; },
    get lastChild() { return this.childNodes.at(-1); },
  });
  const env = vm.createContext({
    Node: { TEXT_NODE: 3 },
    document: {
      createElement: make, createDocumentFragment: () => make('fragment'),
      createTextNode: value => ({ nodeType: 3, value, length: value.length }),
    },
  });
  vm.runInContext(source, env);
  return { tree: env.readingView(sourceText).childNodes, offset: env.sourcePosition, count: env.countCharacters };
}

test('a repeated phrase and inline code keep their exact Markdown positions', () => {
  const sourceText = '## 切线\n\n取 **切线** 与 ' + '\x60x²\x60' + ' 的交点。\n\n> 切线';
  const { tree, offset } = view(sourceText);
  assert.deepEqual(tree.map(node => node.localName), ['h3', 'p', 'blockquote']);
  const [, strong, , code] = tree[1].childNodes;
  assert.equal(offset(strong, 0, false), sourceText.indexOf('**') + 2);
  assert.equal(offset(strong, 1, true), sourceText.indexOf('**') + 4);
  assert.equal(offset(code.firstChild, 1, false), sourceText.indexOf('²'));
  assert.equal(offset(tree[2].firstChild, 0, false), sourceText.lastIndexOf('切线'));
});

test('untrusted text stays literal, including nested markup inside code', () => {
  const html = '<img src="https://invalid.test/slide" onerror="oops()">';
  const { tree } = view(html + '\n\n\x60\x60\x60\n**literal**\n\x60\x60\x60\n\n- example\n- 结论');
  assert.deepEqual(tree.map(node => node.localName), ['p', 'pre', 'ul']);
  assert.equal(tree[0].firstChild.value, html);
  assert.equal(tree[1].firstChild.value, '**literal**');
  assert.equal(tree[2].childNodes.length, 2);
});

test('counts exclude spaces and line breaks and count supplementary characters once', () => {
  const { count } = view('课堂');
  assert.equal(count(' 课 堂\n𝑥²\t'), 4);
  assert.equal(count(''), 0);
});

test('standalone math keeps its own source range even without blank lines or a renderer', () => {
  const text = '先约分\n$$f(x)=x^2$$\n再取极限';
  const { tree, offset } = view(text);
  assert.equal(tree.length, 3);
  assert.equal(tree[1].firstChild.value, '$$f(x)=x^2$$');
  assert.equal(offset(tree[2].firstChild, 0, false), text.indexOf('再'));
});

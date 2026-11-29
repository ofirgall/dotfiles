# python3 -m unittest discover -s test (from the mod folder)
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from picker import unwrap, extract_all

W = 40


def edge(s):
    assert len(s) <= W
    return s


class Unwrap(unittest.TestCase):
    def test_joins_a_url_wrapped_at_the_edge(self):
        a = edge("see https://github.com/herdrdev/herdr/pu")
        text = a + "\n  ll/12/files#diff-1 and more\nnext"
        out = unwrap(text, W)
        self.assertIn("https://github.com/herdrdev/herdr/pull/12/files#diff-1", extract_all(out, "url"))
        self.assertIn("and more", out)

    def test_three_lines(self):
        head = "  ⎿ https://example.com/"
        l1 = head + "a" * (W - len(head))
        l2 = "    " + "b" * (W - 4)
        text = f"{l1}\n{l2}\n    ccc\n"
        want = "https://example.com/" + "a" * (W - len(head)) + "b" * (W - 4) + "ccc"
        self.assertEqual(extract_all(unwrap(text, W), "url"), [want])

    def test_box_borders(self):
        l1 = edge("│ https://example.com/boxed/aaaaaaaaa │")
        text = l1 + "\n│ bbb                                  │"
        self.assertEqual(extract_all(unwrap(text, W), "url"), ["https://example.com/boxed/aaaaaaaaabbb"])

    def test_short_lines_stay(self):
        text = "https://example.com/a\nfoo"
        self.assertEqual(unwrap(text, W), text)
        self.assertEqual(unwrap(text, None), text)

    def test_url_then_prose_on_next_line_at_edge_only_when_url_chars(self):
        l1 = edge("xxxxxxxxxxxx https://example.com/abcdefg")
        text = l1 + "\n  — a dash line"
        self.assertEqual(unwrap(text, W), text)


    def test_a_new_block_is_not_a_continuation(self):
        head = "soft: https://example.com/"
        l1 = head + "x" * (W - len(head))
        text = l1 + "\n  ⎿  Created PR"
        self.assertEqual(unwrap(text, W), text)


if __name__ == "__main__":
    unittest.main()

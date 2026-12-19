# Graceful Failure Demo

This short page checks that a study pack still works when an equation is written incorrectly. Each broken equation below should appear as its original source text with a plain-language warning, while the sentences around it read normally.

$$\frac{a+b$$

The first equation is missing its closing brace, so the fraction never ends.

$$\begin{matrix} 1 & 2 \end{matrix}$$

The second equation uses a matrix environment, which this tool does not support.

$$y = \foo{x} + 1$$

The third equation calls a command named foo that does not exist, although the rest of it is ordinary algebra.

The last equation is written correctly, which shows that one bad expression does not spoil the next.

$$y = \frac{x + 1}{2}$$

---

*Synthetic sample written for the ClearPack STEM demo.*

# Section 2.3: Rates of Change

How fast is something changing at this exact moment? That question sits underneath much of science, from the speed of a falling stone to the growth of a bacterial colony. This section builds the idea of an instantaneous rate of change in three steps: the average rate over an interval, a limit that shrinks the interval to nothing, and the derivative that results.

By the end of this section, you should be able to compute an average rate of change, explain how a limit turns it into an instantaneous rate, and interpret the result in context.

## Average rate of change

Suppose a quantity $y = f(x)$ changes as the input moves from $x = a$ to $x = b$. The average rate of change over that interval is the change in output divided by the change in input.

$$\frac{f(b) - f(a)}{b - a}$$

Geometrically, this is the slope of the secant line that joins the two points on the graph where $x = a$ and $x = b$. A secant line ignores everything the function does between those points, which is why an average can hide a great deal of variation.

## From average to instantaneous

To find the rate of change at a single input $a$, imagine sliding the second point toward the first. If we write the gap between the two inputs as $h$, the instantaneous rate of change is the limit of the average rate as $h$ approaches zero.

$$\lim_{h \to 0} \frac{f(a + h) - f(a)}{h}$$

When this limit exists, it is called the derivative of $f$ at $a$, and it equals the slope of the tangent line at that point. When the limit does not exist, as happens at a sharp corner, the function is not differentiable there.

## Worked example

Let $f(x) = x^2$ and choose $a = 3$. The average rate of change from $x = 3$ to $x = 3 + h$ simplifies as follows.

$$\frac{(3 + h)^2 - 9}{h} = \frac{6h + h^2}{h} = 6 + h$$

As $h$ approaches zero, the expression $6 + h$ approaches 6, so the instantaneous rate of change at $x = 3$ is 6. If $f(x)$ gives the area in square meters of a square whose side is $x$ meters long, then at that moment the area grows by about 6 square meters for each additional meter of side length.

Rates always carry units of output per unit of input. When $f$ measures distance in meters and $x$ measures time in seconds, every rate of change of $f$ is a speed in meters per second, whether it is an average over an interval or an instantaneous value.

## Review questions

1. Find the average rate of change of $f(x) = x^2 + 1$ on the interval from $x = 1$ to $x = 4$.
2. Use the limit definition to find the instantaneous rate of change of $f(x) = 5x - 2$ at $x = 3$.
3. Explain in your own words why the average rate of change approaches the instantaneous rate as $h$ approaches zero.
4. A population is modeled by $P = 100 \cdot 2^x$, where $x$ is measured in hours. Is its rate of change constant, and how can you tell?
5. Without computing a limit, use the graph of $y = \sin x$ to decide whether its rate of change at $x = 0$ is positive or negative.

:::check What is the average rate of change of $f(x) = x^2$ from $x = 1$ to $x = 3$?
Divide the change in output by the change in input:

$$\frac{f(3) - f(1)}{3 - 1} = \frac{9 - 1}{2} = 4$$
:::

:::check What does the instantaneous rate of change at $x = 3$ describe?
How fast the output is changing at that single input. It is the value the average rate of change approaches as $h$ approaches zero.
:::

:::check What units does a rate of change carry?
Units of output per unit of input, such as meters per second when distance in meters depends on time in seconds.
:::

---

*This section is original synthetic text written for the ClearPack STEM demo and is not taken from any published textbook.*

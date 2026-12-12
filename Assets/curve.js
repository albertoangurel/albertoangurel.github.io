"use strict";

const canvas = document.querySelector(".curve canvas");
const ctx = canvas.getContext("2d");

if (ctx) {
    const get = id => document.getElementById(id);
    const model = get("curve-model");
    const customForm = get("curve-custom");
    const customError = get("curve-custom-error");
    const supportedPrimes = [...new Set(ellipticCurveData.flatMap(item => Object.keys(item.fields)))].map(Number);
    supportedPrimes.sort((a, b) => a - b);
    const primeSelect = get("curve-prime");
    const modeButton = get("curve-mode");
    const changeButton = get("curve-change");
    const optionsPanel = get("curve-options");
    const primeButton = get("curve-change-prime");
    const fieldPanel = get("curve-field");
    const instructions = get("curve-instructions");
    const coordinateP = get("curve-coordinate-p");
    const coordinateQ = get("curve-coordinate-q");
    const coordinateSum = get("curve-coordinate-sum");
    const { width, height } = canvas;
    const colors = { p: "#88d4ff", q: "#ffbd83", sum: "#d9f488", line: "#bda4d5" };
    let finite = false;
    let next = 0;
    let selected;
    let preview;
    let curve = ellipticCurveData[0];
    let realScale = 1;
    let prime;
    let points;
    let realBranches;

    const rhs = x => x ** 3 + curve.a * x + curve.b;
    const residue = (n, p) => ((n % p) + p) % p;
    const mod = n => residue(n, prime);
    const infinity = [489, 46];
    const format = point => point
        ? "(" + point.map(value => finite ? value : Number(value.toPrecision(6))).join(", ") + ")"
        : "O";

    function inverse(value, p) {
        const reduced = residue(value, p);
        for (let candidate = 1; candidate < p; candidate++) {
            if (residue(reduced * candidate, p) === 1) return candidate;
        }
        throw new RangeError("No inverse in the selected field");
    }

    function decimalFraction(value) {
        const [mantissa, exponent = "0"] = String(value).split("e");
        const digits = mantissa.split(".")[1]?.length ?? 0;
        const shift = Number(exponent) - digits;
        let numerator = BigInt(mantissa.replace(".", "")) * 10n ** BigInt(Math.max(0, shift));
        let denominator = 10n ** BigInt(Math.max(0, -shift));
        for (const factor of [2n, 5n]) {
            while (denominator % factor === 0n && numerator % factor === 0n) {
                numerator /= factor;
                denominator /= factor;
            }
        }
        return [numerator, denominator];
    }

    function makeCustomCurve(a, b) {
        const [an, ad] = decimalFraction(a);
        const [bn, bd] = decimalFraction(b);
        if (4n * an ** 3n * bd ** 2n + 27n * bn ** 2n * ad ** 3n === 0n) return null;

        const fields = {};
        const fieldA = {};
        for (const p of supportedPrimes) {
            const primeBig = BigInt(p);
            if (ad % primeBig === 0n || bd % primeBig === 0n) continue;
            const ap = residue(Number(an % primeBig) * inverse(Number(ad % primeBig), p), p);
            const bp = residue(Number(bn % primeBig) * inverse(Number(bd % primeBig), p), p);
            if (residue(4 * ap ** 3 + 27 * bp ** 2, p) === 0) continue;

            const roots = Array.from({ length: p }, () => []);
            for (let y = 0; y < p; y++) roots[y ** 2 % p].push(y);
            fields[p] = [];
            for (let x = 0; x < p; x++) {
                for (const y of roots[residue(x ** 3 + ap * x + bp, p)]) fields[p].push([x, y]);
            }
            fieldA[p] = ap;
        }

        const linear = a === 0 ? "" : (a < 0 ? " − " : " + ") + (Math.abs(a) === 1 ? "" : Math.abs(a)) + "x";
        const constant = b === 0 ? "" : (b < 0 ? " − " : " + ") + Math.abs(b);
        return { a, b, fields, fieldA, equation: "y² = x³" + linear + constant, custom: true };
    }

    function add(p, q) {
        if (!p || !q) return { sum: p || q };
        const [x1, y1] = p;
        const [x2, y2] = q;
        if (x1 === x2 && (finite ? mod(y1 + y2) === 0 : y1 === -y2)) {
            return { sum: null, vertical: x1 };
        }

        let numerator = y2 - y1;
        let denominator = x2 - x1;
        if (x1 === x2) {
            const a = finite ? (curve.fieldA?.[prime] ?? curve.a) : curve.a;
            numerator = 3 * x1 ** 2 + a;
            denominator = 2 * y1;
        }

        let slope = numerator / denominator;
        if (finite) {
            slope = mod(numerator * inverse(denominator, prime));
        }
        const intercept = y1 - slope * x1;
        let x = slope ** 2 - x1 - x2;
        let y = slope * (x1 - x) - y1;
        if (finite) {
            x = mod(x);
            y = mod(y);
        }
        return { sum: [x, y], third: [x, y === 0 ? 0 : finite ? mod(-y) : -y], slope, intercept };
    }

    function line(from, to, color, weight = 1, dash = []) {
        ctx.strokeStyle = color;
        ctx.lineWidth = weight;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(...from);
        ctx.lineTo(...to);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    function dot([x, y], color, radius) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
    }

    function label(text, x, y, color = "#eee3f2") {
        ctx.fillStyle = color;
        ctx.font = "16px monospace";
        ctx.fillText(text, x, y);
    }

    function project(point) {
        if (!point) return infinity;
        const [x, y] = point;
        return finite
            ? [44 + x * 240 / (prime - 1), 278 - y * 240 / (prime - 1)]
            : [244 + 75 * x / realScale, 160 - 35 * y / realScale ** 1.5];
    }

    function inside(point) {
        return point[0] >= 12 && point[0] <= width - 12 &&
            point[1] >= 12 && point[1] <= height - 12;
    }

    function mark(point, name, color, offset = -9) {
        const pixel = project(point);
        if (!inside(pixel)) return;
        const [x, y] = pixel;
        dot(pixel, color, 5);
        label(name, Math.min(x + 8, width - 49), y + offset, color);
    }

    function drawBase() {
        ctx.fillStyle = "#211b2b";
        ctx.fillRect(0, 0, width, height);

        if (finite) {
            const stride = prime > 41 ? 5 : prime > 23 ? 2 : 1;
            for (let i = 0; i < prime; i += stride) {
                const [x, y] = project([i, i]);
                line([x, 38], [x, 278], "#483b55");
                line([44, y], [284, y], "#483b55");
            }
            for (const point of points.slice(1)) {
                dot(project(point), "#b5a6c9", Math.min(3.5, 75 / (prime - 1)));
            }
            label("0", 28, 299);
            label(String(prime - 1), 265, 299);
            label(String(prime - 1), 12, 44);
            label("x", 295, 284);
            label("y", 40, 26);
        } else {
            for (let x = -3; x <= 4; x++) {
                const [px] = project([x * realScale, 0]);
                line([px, 0], [px, height], x ? "#483b55" : "#9585a4");
            }
            for (let y = -4; y <= 4; y++) {
                const [, py] = project([0, y * realScale ** 1.5]);
                line([0, py], [width, py], y ? "#483b55" : "#9585a4");
            }
            label("x", width - 22, 150);
            label("y", 254, 22);
            ctx.strokeStyle = colors.line;
            ctx.lineWidth = 2.5;
            for (const branch of realBranches) {
                ctx.beginPath();
                ctx.moveTo(...project(branch[0]));
                for (const point of branch.slice(1)) ctx.lineTo(...project(point));
                ctx.stroke();
            }
        }
        dot(infinity, "#b5a6c9", 3);
        label("O", 500, 51);
    }

    function drawSum() {
        drawBase();
        const [p, q] = selected.map(index => points[index]);
        const { sum, third, slope, intercept, vertical } = add(p, q);
        if (vertical !== undefined) {
            const [x] = project([vertical, 0]);
            line([x, finite ? 38 : 0], [x, finite ? 278 : height], colors.sum, 1.5, [5, 5]);
        } else if (slope !== undefined) {
            if (finite) {
                drawModularLine(slope, intercept);
            } else {
                const left = -244 * realScale / 75;
                const right = (width - 244) * realScale / 75;
                line(project([left, slope * left + intercept]),
                    project([right, slope * right + intercept]), colors.sum, 1.5, [5, 5]);
            }
            line(project(third), project(sum), colors.sum, 1.5, [5, 5]);
            if (third[1] !== sum[1]) mark(third, "R", colors.line, 17);
        }
        mark(p, "P", colors.p, 17);
        mark(q, "Q", colors.q, 32);
        const offscreen = !finite && sum && !inside(project(sum));
        if (offscreen) {
            const [x, y] = project(sum);
            const dx = x - width / 2;
            const dy = y - height / 2;
            const edge = Math.min((width / 2 - 43) / Math.abs(dx), (height / 2 - 23) / Math.abs(dy));
            const arrowX = width / 2 + dx * edge;
            const arrowY = height / 2 + dy * edge;
            const length = Math.hypot(dx, dy);
            line([arrowX - 18 * dx / length, arrowY - 18 * dy / length],
                [arrowX, arrowY], colors.sum, 2);
            dot([arrowX, arrowY], colors.sum, 3);
            label("P+Q", arrowX + 6, arrowY - 5, colors.sum);
        } else {
            mark(sum, "P+Q", colors.sum);
        }
        coordinateP.textContent = format(p);
        coordinateQ.textContent = format(q);
        coordinateSum.textContent = format(sum);
        if (preview !== undefined) {
            const [x, y] = project(points[preview]);
            ctx.strokeStyle = "#fffdf7";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(x, y, 9, 0, Math.PI * 2);
            ctx.stroke();
        }
    }

    function drawModularLine(slope, intercept) {
        // Use the least absolute lift of the slope and split at the field boundary.
        const lift = slope > prime / 2 ? slope - prime : slope;
        const draw = (from, to) => line(project(from), project(to), colors.sum, 1.5, [5, 5]);
        for (let x = 0; x < prime; x++) {
            const y = mod(slope * x + intercept);
            dot(project([x, y]), colors.sum, 2);
            if (x === prime - 1) break;
            const end = y + lift;
            if (end >= -0.5 && end <= prime - 0.5) {
                draw([x, y], [x + 1, end]);
            } else {
                const boundary = end < -0.5 ? -0.5 : prime - 0.5;
                const wrap = end < -0.5 ? prime : -prime;
                const crossing = x + (boundary - y) / lift;
                draw([x, y], [crossing, boundary]);
                draw([crossing, boundary + wrap], [x + 1, end + wrap]);
            }
        }
    }

    function sampleReal() {
        realScale = curve.custom ? Math.max(Math.sqrt(Math.abs(curve.a)), Math.cbrt(Math.abs(curve.b))) : 1;
        realBranches = [];
        let branch = [];
        // Include the actual real roots so the 2-torsion points are selectable.
        function rootBetween(left, right) {
            const leftSign = Math.sign(rhs(left));
            for (let i = 0; i < 45; i++) {
                const middle = (left + right) / 2;
                if (Math.sign(rhs(middle)) === leftSign) left = middle;
                else right = middle;
            }
            return [(left + right) / 2, 0];
        }

        let previousX = -3.25 * realScale;
        for (let i = -650; i <= 840; i++) {
            const x = i * realScale / 200;
            const ySquared = rhs(x);
            const previousSquared = rhs(previousX);
            if (ySquared >= 0) {
                if (previousSquared < 0 && ySquared > 0) branch.push(rootBetween(previousX, x));
                branch.push([x, Math.sqrt(ySquared)]);
            } else if (branch.length) {
                if (previousSquared > 0) branch.push(rootBetween(previousX, x));
                realBranches.push(branch);
                branch = [];
            }
            previousX = x;
        }
        if (branch.length) realBranches.push(branch);
        realBranches.push(...realBranches.map(upper => upper.map(([x, y]) => [x, -y])));
        points = [null, ...realBranches.flat().filter(point => inside(project(point)))];
        const positive = points.map((point, i) => ({ point, i }))
            .filter(({ point }) => point && point[0] > 0 && point[1] > 0);
        selected = [.12, .32].map(fraction => positive[Math.floor(positive.length * fraction)].i);
    }

    function setField() {
        const preferred = primeSelect.value || "23";
        const primes = Object.keys(curve.fields);
        primeSelect.replaceChildren(...primes.map(p => new Option(p, p)));
        primeSelect.value = primes.includes(preferred) ? preferred : primes[0];
        prime = Number(primeSelect.value);
        points = [null, ...curve.fields[prime]];
        selected = [3, 4].map(index => Math.min(index, points.length - 1));
        primeButton.textContent = "Change prime · " + prime;
    }

    function reset() {

        next = 0;
        preview = undefined;
        instructions.textContent = "Click the plot to place P, then Q. With the plot focused, use the arrow keys and Enter.";
        get("curve-equation").textContent = curve.equation;
        if (finite) setField();
        else sampleReal();
        drawSum();
    }

    canvas.addEventListener("click", event => {
        const rect = canvas.getBoundingClientRect();
        const x = (event.clientX - rect.left) * width / rect.width;
        const y = (event.clientY - rect.top) * height / rect.height;
        let closest = 0;
        let distance = Infinity;
        points.forEach((point, index) => {
            const [px, py] = project(point);
            const squared = (px - x) ** 2 + (py - y) ** 2;
            if (squared < distance) {
                distance = squared;
                closest = index;
            }
        });
        if (distance > 20 ** 2) return;
        choosePoint(closest);
    });

    function choosePoint(index) {
        selected[next] = index;
        next = 1 - next;
        preview = undefined;
        instructions.textContent = "Choose point " + (next ? "Q" : "P") +
            " on the plot. With the plot focused, use the arrow keys and Enter.";
        drawSum();
    }

    canvas.addEventListener("keydown", event => {
        const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
        if (direction) {
            event.preventDefault();
            const start = preview ?? selected[next];
            const stride = !finite && event.shiftKey ? 20 : 1;
            preview = (start + direction * stride + points.length) % points.length;
            instructions.textContent = "Point " + (next ? "Q" : "P") + " at " +
                format(points[preview]) + ". Press Enter to select.";
            drawSum();
        } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            choosePoint(preview ?? selected[next]);
        }
    });

    canvas.addEventListener("blur", () => {
        if (preview === undefined) return;
        preview = undefined;
        drawSum();
    });

    changeButton.addEventListener("click", () => {
        optionsPanel.hidden = !optionsPanel.hidden;
        changeButton.setAttribute("aria-expanded", String(!optionsPanel.hidden));
        if (!optionsPanel.hidden) model.focus();
    });
    modeButton.addEventListener("click", () => {
        finite = !finite;
        modeButton.textContent = finite ? "Real-number arithmetic" : "Finite-field arithmetic";
        fieldPanel.hidden = true;
        primeButton.setAttribute("aria-expanded", "false");
        primeButton.hidden = !finite;
        reset();
    });

    primeButton.addEventListener("click", () => {
        fieldPanel.hidden = !fieldPanel.hidden;
        primeButton.setAttribute("aria-expanded", String(!fieldPanel.hidden));
        if (!fieldPanel.hidden) primeSelect.focus();
    });

    model.addEventListener("change", () => {
        customForm.hidden = model.value !== "custom";
        customError.hidden = true;
        if (customForm.hidden) {
            curve = ellipticCurveData[model.value];
            reset();
        } else {
            get("curve-a").focus();
        }
    });
    customForm.addEventListener("submit", event => {
        event.preventDefault();
        const a = get("curve-a").valueAsNumber;
        const b = get("curve-b").valueAsNumber;
        if ([a, b].some(value => !Number.isFinite(value) || Math.abs(value) > 1e6 ||
            (value !== 0 && Math.abs(value) < 1e-12))) {
            customError.textContent = "Use zero or coefficients with magnitudes from 10⁻¹² to 10⁶.";
            customError.hidden = false;
            return;
        }
        const customCurve = makeCustomCurve(a, b);
        if (!customCurve) {
            customError.textContent = "This curve is singular. Choose A and B with 4A³ + 27B² ≠ 0.";
            customError.hidden = false;
            return;
        }
        customError.hidden = true;
        curve = customCurve;
        reset();
    });
    primeSelect.addEventListener("change", reset);
    model.replaceChildren(...ellipticCurveData.map((item, i) => new Option(item.equation, i)),
        new Option("Custom A and B", "custom"));
    reset();
}

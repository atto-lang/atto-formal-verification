import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.IOException;

public final class LeaseReclaimReference {
    public static void main(String[] args) throws IOException {
        var reader = new BufferedReader(new InputStreamReader(System.in));
        for (String line; (line = reader.readLine()) != null;) {
            var values = line.split(" ");
            if (values.length != 7) throw new IllegalArgumentException("arity");
            int g = Integer.parseInt(values[0]), p = Integer.parseInt(values[1]);
            int u = Integer.parseInt(values[2]), a = Integer.parseInt(values[3]);
            int op = Integer.parseInt(values[4]), req = Integer.parseInt(values[5]);
            int id = Integer.parseInt(values[6]), bit = 1 << id, ok = 0;
            if (g < 1 || g > 3 || p < 0 || p > 2 || u < 0 || u > 3 || a < 0 || a > 3
                    || (a & ~u) != 0 || op < 0 || op > 4 || id < 0 || id > 1 || (p == 2 && a != 0))
                throw new IllegalArgumentException("invalid model input");
            switch (op) {
                case 0 -> { if (p == 0 && req == g && (u & bit) == 0) { u |= bit; a |= bit; ok = 1; } }
                case 1 -> { if (req == g && (a & bit) != 0) { a &= ~bit; ok = 1; } }
                case 2 -> { if (p == 0) { p = 1; ok = 1; } }
                case 3 -> { if (p == 1 && a == 0) { p = 2; ok = 1; } }
                case 4 -> { if (p == 2 && g < 3) { g++; p = u = a = 0; ok = 1; } }
                default -> throw new AssertionError();
            }
            System.out.printf("%d %d %d %d %d%n", ok, g, p, u, a);
        }
    }
}

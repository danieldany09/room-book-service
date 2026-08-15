import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Scanner;
import java.util.Set;

public class MaxProfit {

    public static void main(String[] args) {
        if (args.length > 0) {
            for (String arg : args) {
                int n = Integer.parseInt(arg.trim());
                System.out.println("Time Unit: " + n);
                maxProfit(n);
                System.out.println();
            }
        } else {
            try (Scanner scanner = new Scanner(System.in)) {
                System.out.print("Enter time units (n): ");
                int n = scanner.nextInt();
                maxProfit(n);
            }
        }
    }


    public static void maxProfit(int n) {
        final int[] buildTime = {5, 4, 10};
        final int[] rate = {1500, 1000, 2000};
        final char[] label = {'T', 'P', 'C'};

        long[] best = new long[n + 1];
        List<Set<List<Integer>>> mixes = new ArrayList<>();
        for (int t = 0; t <= n; t++) {
            Set<List<Integer>> base = new LinkedHashSet<>();
            base.add(Arrays.asList(0, 0, 0));
            mixes.add(base);
        }

        for (int t = 1; t <= n; t++) {
            for (int b = 0; b < buildTime.length; b++) {
                int remaining = t - buildTime[b];
                if (remaining <= 0) {
                    continue; // must finish before the deadline to earn anything
                }
                long earned = (long) remaining * rate[b] + best[remaining];
                if (earned < best[t]) {
                    continue;
                }
                if (earned > best[t]) {
                    best[t] = earned;
                    mixes.get(t).clear();
                }
                for (List<Integer> mix : mixes.get(remaining)) {
                    List<Integer> extended = new ArrayList<>(mix);
                    extended.set(b, extended.get(b) + 1);
                    mixes.get(t).add(extended);
                }
            }
        }

        System.out.println("Earnings: $" + best[n]);
        System.out.println("Solutions");
        int i = 1;
        for (List<Integer> mix : mixes.get(n)) {
            StringBuilder line = new StringBuilder(i++ + ".");
            for (int b = 0; b < label.length; b++) {
                line.append(' ').append(label[b]).append(": ").append(mix.get(b));
            }
            System.out.println(line);
        }
    }
}

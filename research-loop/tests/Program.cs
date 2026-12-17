using System;
using System.Collections.Generic;
using ResearchLoop;

internal static class Program
{
    private static int failed;

    private static void Check(bool ok, string what)
    {
        Console.WriteLine((ok ? "ok   " : "FAIL ") + what);
        if (!ok)
        {
            failed++;
        }
    }

    /// <summary>Runs the loop n times with everything queueable and returns the queued ids.</summary>
    private static string Run(LoopPlan p, int n, Func<string, bool> can = null)
    {
        var queued = new List<string>();
        for (int i = 0; i < n; i++)
        {
            int index = p.Pick(can ?? (_ => true));
            if (index < 0)
            {
                queued.Add("-");
                continue;
            }
            queued.Add(p.Steps[index]);
            p.Queued(index);
        }
        return string.Join(" ", queued);
    }

    private static LoopPlan Plan(params string[] ids)
    {
        var p = new LoopPlan();
        foreach (string id in ids)
        {
            p.Add(id);
        }
        return p;
    }

    private static int Main()
    {
        Check(Run(Plan("A"), 3) == "A A A", "one step repeats");
        Check(Run(Plan("A", "B"), 5) == "A B A B A", "two steps alternate");
        Check(Run(Plan("A", "A", "B"), 6) == "A A B A A B", "A twice per B");
        Check(Run(Plan("A", "B", "C"), 4, id => id != "B") == "A C A C", "locked step skipped, not removed");
        Check(Run(Plan("A", "B"), 2, _ => false) == "- -", "nothing unlocked");
        Check(Run(Plan(), 1) == "-", "empty loop");

        var p = Plan("A", "B", "C");
        p.Queued(0); // next: B
        p.Move(1, 1); // B moves down, marker follows it
        Check(string.Join("", p.Steps) == "ACB" && p.Next == 2, "move keeps the next marker on its step");
        p.RemoveAt(0); // remove A before the marker
        Check(string.Join("", p.Steps) == "CB" && p.Next == 1, "remove before the marker shifts it");
        p.RemoveAt(1);
        Check(string.Join("", p.Steps) == "C" && p.Next == 0, "removing the marked last step wraps to 0");
        p.SetNext(5);
        Check(p.Next == 0, "set next out of range ignored");

        var bad = Plan("ok_id", "bad id", "tab\tid", "", null, new string('a', 101), "x,y");
        Check(string.Join("|", bad.Steps) == "ok_id", "unsafe ids refused");
        var full = new LoopPlan();
        for (int i = 0; i < 40; i++)
        {
            full.Add("_base_mining_efficiency");
        }
        Check(full.Steps.Count == LoopPlan.MaxSteps, "at most 32 steps");

        var loops = new Dictionary<string, LoopPlan>
        {
            ["My World"] = Plan("_base_mining_efficiency", "_base_pumpjack_efficiency", "_base_pumpjack_efficiency"),
            ["Other\tWorld\n"] = Plan("_base_pumpjack_efficiency"),
            [""] = Plan("x"),
        };
        loops["My World"].Enabled = true;
        loops["My World"].Next = 2;
        string text = LoopFile.Write(loops);
        Check(!text.Contains("Other\tWorld"), "tabs in world names replaced");
        Dictionary<string, LoopPlan> back = LoopFile.Parse(text);
        Check(back.Count == 3 && back.ContainsKey("My World") && back.ContainsKey("Other World") && back.ContainsKey("*"), "worlds round trip\n     " + text.Replace("\t", "\\t").Replace("\n", "\\n"));
        LoopPlan mine = back["My World"];
        Check(mine.Enabled && mine.Next == 2 && mine.Steps.Count == 3 && mine.Steps[1] == "_base_pumpjack_efficiency", "plan round trip");
        Check(!back["Other World"].Enabled, "off round trip");

        Dictionary<string, LoopPlan> broken = LoopFile.Parse("garbage\nW\ton\t99\tA,B\nX\toff\tnope\tbad id,C\r\n\n");
        Check(broken.Count == 2 && broken["W"].Next == 0 && broken["W"].Steps.Count == 2, "next out of range reset");
        Check(broken["X"].Steps.Count == 1 && broken["X"].Steps[0] == "C" && broken["X"].Next == 0, "bad id and bad next dropped");
        Check(LoopFile.Parse(null).Count == 0, "null file");

        Console.WriteLine(failed == 0 ? "all tests passed" : failed + " failed");
        return failed == 0 ? 0 : 1;
    }
}

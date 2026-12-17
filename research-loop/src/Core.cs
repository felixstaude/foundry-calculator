using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace ResearchLoop
{
    /// <summary>
    /// The loop of one world: an ordered list of research ids that is worked through again and again, and the step that
    /// comes next. Every loop pattern is a list: "A" repeats A, "A B" alternates, "A A B" does A twice per B.
    /// Game independent, so it can be tested without FOUNDRY (tests/).
    /// </summary>
    public sealed class LoopPlan
    {
        public const int MaxSteps = 32;

        public bool Enabled;
        public readonly List<string> Steps = new List<string>();
        /// <summary>Index of the step that is queued next (always valid while there are steps).</summary>
        public int Next;

        public void Add(string id)
        {
            if (!Ids.IsSafe(id) || Steps.Count >= MaxSteps)
            {
                return;
            }
            Steps.Add(id);
            Clamp();
        }

        public void RemoveAt(int index)
        {
            if (index < 0 || index >= Steps.Count)
            {
                return;
            }
            Steps.RemoveAt(index);
            if (index < Next)
            {
                Next--;
            }
            Clamp();
        }

        /// <summary>Moves a step up (delta -1) or down (+1); the marker for the next step stays on the same step.</summary>
        public void Move(int index, int delta)
        {
            int to = index + delta;
            if (index < 0 || index >= Steps.Count || to < 0 || to >= Steps.Count)
            {
                return;
            }
            string s = Steps[index];
            Steps[index] = Steps[to];
            Steps[to] = s;
            if (Next == index)
            {
                Next = to;
            }
            else if (Next == to)
            {
                Next = index;
            }
        }

        public void SetNext(int index)
        {
            if (index >= 0 && index < Steps.Count)
            {
                Next = index;
            }
        }

        /// <summary>
        /// The step to queue now: the next one that can be queued, going round the loop once. Steps that cannot be
        /// queued (not unlocked yet, unknown after a mod was removed) are skipped, not removed. -1: none.
        /// </summary>
        public int Pick(Func<string, bool> canQueue)
        {
            for (int i = 0; i < Steps.Count; i++)
            {
                int index = (Next + i) % Steps.Count;
                if (canQueue(Steps[index]))
                {
                    return index;
                }
            }
            return -1;
        }

        /// <summary>The step at index was queued: the loop goes on after it.</summary>
        public void Queued(int index)
        {
            if (Steps.Count > 0 && index >= 0 && index < Steps.Count)
            {
                Next = (index + 1) % Steps.Count;
            }
        }

        private void Clamp()
        {
            if (Steps.Count == 0 || Next < 0 || Next >= Steps.Count)
            {
                Next = 0;
            }
        }

        internal void Normalize() => Clamp();
    }

    /// <summary>Research identifiers as the game writes them (e.g. _base_pumpjack_efficiency).</summary>
    public static class Ids
    {
        public static bool IsSafe(string id)
        {
            if (string.IsNullOrEmpty(id) || id.Length > 100)
            {
                return false;
            }
            foreach (char c in id)
            {
                bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '.' || c == ':' || c == '-';
                if (!ok)
                {
                    return false;
                }
            }
            return true;
        }
    }

    /// <summary>
    /// The loops of all worlds in one small text file, one line per world:
    /// <c>world-name TAB on|off TAB next TAB id,id,…</c>. World names are kept as they are (tabs and line breaks
    /// replaced); anything that does not parse is dropped, so a broken file only loses that line.
    /// </summary>
    public static class LoopFile
    {
        public const int MaxWorlds = 200;
        /// <summary>Key for a world whose name the game does not show.</summary>
        public const string AnyWorld = "*";

        public static Dictionary<string, LoopPlan> Parse(string text)
        {
            var result = new Dictionary<string, LoopPlan>(StringComparer.Ordinal);
            if (string.IsNullOrEmpty(text))
            {
                return result;
            }
            foreach (string raw in text.Split('\n'))
            {
                string line = raw.TrimEnd('\r');
                string[] parts = line.Split('\t');
                if (parts.Length != 4 || parts[0].Length == 0 || parts[0].Length > 200 || result.Count >= MaxWorlds)
                {
                    continue;
                }
                var plan = new LoopPlan { Enabled = parts[1] == "on" };
                foreach (string id in parts[3].Split(','))
                {
                    plan.Add(id.Trim());
                }
                if (int.TryParse(parts[2], out int next))
                {
                    plan.Next = next;
                }
                plan.Normalize();
                result[parts[0]] = plan;
            }
            return result;
        }

        public static string Write(Dictionary<string, LoopPlan> plans)
        {
            var sb = new StringBuilder();
            foreach (KeyValuePair<string, LoopPlan> kv in plans.OrderBy(k => k.Key, StringComparer.Ordinal).Take(MaxWorlds))
            {
                string world = WorldKey(kv.Key);
                LoopPlan p = kv.Value;
                sb.Append(world).Append('\t')
                    .Append(p.Enabled ? "on" : "off").Append('\t')
                    .Append(p.Next).Append('\t')
                    .Append(string.Join(",", p.Steps.Where(Ids.IsSafe)))
                    .Append('\n');
            }
            return sb.ToString();
        }

        /// <summary>A world name usable as a key in the file.</summary>
        public static string WorldKey(string world)
        {
            if (string.IsNullOrWhiteSpace(world))
            {
                return AnyWorld;
            }
            string w = world.Trim().Replace('\t', ' ').Replace('\r', ' ').Replace('\n', ' ');
            return w.Length > 200 ? w.Substring(0, 200) : w;
        }
    }
}

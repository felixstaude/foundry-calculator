using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using HarmonyLib;
using UnityEngine;

namespace ResearchSync
{
    /// <summary>
    /// Reads which research and exploration unlocks the running game has finished.
    ///
    /// The game's research API is not documented and may be renamed by updates, so the reader finds it by reflection
    /// once per world: known method names first, then methods whose name and signature fit ("is … done/completed",
    /// bool, one template or id parameter). What it found is written to Player.log ("[ResearchSync] research check:
    /// …"), together with a list of the candidates it saw, so a game update that breaks it is easy to spot and fix.
    /// Only reading members are called; nothing in the game is changed.
    /// </summary>
    internal sealed class ResearchReader
    {
        private readonly Source research;
        private readonly Source exploration;
        private readonly MethodInfo levelMethod;
        private readonly bool levelTakesTemplate;

        public bool CanRead => research != null;
        public string Description { get; }

        private ResearchReader(Source research, Source exploration, MethodInfo levelMethod, bool levelTakesTemplate)
        {
            this.research = research;
            this.exploration = exploration;
            this.levelMethod = levelMethod;
            this.levelTakesTemplate = levelTakesTemplate;
            Description = "research check: " + (research?.Describe() ?? "NOT FOUND")
                + "; exploration check: " + (exploration?.Describe() ?? "not found")
                + "; endless levels: " + (levelMethod != null ? Sig(levelMethod) : "not found");
        }

        public static ResearchReader Create()
        {
            Type researchSystem = AccessTools.TypeByName("ResearchSystem");
            Type researchTemplate = AccessTools.TypeByName("ResearchTemplate");
            Type explorationSystem = AccessTools.TypeByName("ExplorationSystem");
            Type explorationTemplate = AccessTools.TypeByName("ExplorationUnlockTemplate");

            LogCandidates(researchSystem);
            LogCandidates(explorationSystem);

            Source r = Source.Find(researchSystem, researchTemplate, PreferredResearch, ResearchWords);
            Source e = Source.Find(explorationSystem, explorationTemplate, PreferredExploration, ExplorationWords);
            MethodInfo level = null;
            bool levelTemplate = false;
            if (r != null)
            {
                level = FindLevelMethod(researchSystem, researchTemplate, out levelTemplate);
            }
            return new ResearchReader(r, e, level, levelTemplate);
        }

        /// <summary>Finished research and unlock ids, and levels of endless research; null when the game is not ready.</summary>
        public ResearchState Read(string gameVersion)
        {
            if (research == null)
            {
                return null;
            }
            object system = research.System();
            if (system == null)
            {
                return null;
            }
            List<string> done = research.Done(system);
            if (done == null)
            {
                return null;
            }
            List<string> unlocks = new List<string>();
            if (exploration != null)
            {
                object ex = exploration.System();
                if (ex != null)
                {
                    unlocks = exploration.Done(ex) ?? new List<string>();
                }
            }
            var levels = new List<KeyValuePair<string, int>>();
            if (levelMethod != null)
            {
                foreach (object template in research.Templates())
                {
                    if (!IsEndless(template))
                    {
                        continue;
                    }
                    try
                    {
                        object arg = levelTakesTemplate ? template : Template.Id(template);
                        if (arg == null)
                        {
                            continue;
                        }
                        object n = levelMethod.Invoke(levelMethod.IsStatic ? null : system, new[] { arg });
                        string id = Template.Identifier(template);
                        long value = Convert.ToInt64(n);
                        if (id != null && value >= 0 && value <= 1000000)
                        {
                            levels.Add(new KeyValuePair<string, int>(id, (int)value));
                        }
                    }
                    catch (Exception)
                    {
                        // One template that the method does not like: leave it out.
                    }
                }
            }
            return new ResearchState(gameVersion, done, unlocks, levels);
        }

        private static bool IsEndless(object template)
        {
            object flags = Template.Get(template, "flags");
            string text = flags?.ToString() ?? "";
            return text.Contains("ENDLESS_RESEARCH") && !text.Contains("MANUAL_ENDLESS_RESEARCH");
        }

        // ---------- Finding the API ----------

        private static readonly string[] PreferredResearch =
        {
            "isResearchDone", "isResearchCompleted", "isResearchFinished", "isResearched", "isResearchComplete",
            "hasResearch", "hasResearched", "isResearchUnlocked",
        };

        private static readonly string[] PreferredExploration =
        {
            "isExplorationUnlockUnlocked", "isExplorationUnlockDone", "isExplorationUnlockCompleted", "isUnlockDone",
            "isUnlocked", "isUnlockCompleted", "hasUnlock", "isExplorationUnlocked",
        };

        private static readonly string[] ResearchWords = { "done", "complete", "finished", "researched" };
        private static readonly string[] ExplorationWords = { "unlocked", "done", "complete", "finished" };

        private static readonly string[] Excluded =
        {
            "queue", "visible", "available", "can", "auto", "progress", "current", "notif", "hidden", "demo",
            "entitle", "require", "depend", "tier", "category", "running", "active", "select", "hover", "pending",
        };

        private static MethodInfo FindLevelMethod(Type system, Type template, out bool takesTemplate)
        {
            takesTemplate = false;
            if (system == null)
            {
                return null;
            }
            string[] words = { "endless", "count", "level", "completion" };
            string[] bad = { "require", "sciencepack", "cost", "input", "time", "queue", "max", "progress", "manual" };
            foreach (MethodInfo m in AccessTools.GetDeclaredMethods(system))
            {
                if (!IsInteger(m.ReturnType) || m.GetParameters().Length != 1 || m.IsGenericMethod)
                {
                    continue;
                }
                string name = m.Name.ToLowerInvariant();
                // Only methods that read by their name (get…, is…, has…).
                if (!name.StartsWith("get") && !name.StartsWith("is") && !name.StartsWith("has"))
                {
                    continue;
                }
                if (!name.Contains("research") && !name.Contains("endless"))
                {
                    continue;
                }
                if (!words.Any(name.Contains) || bad.Any(name.Contains))
                {
                    continue;
                }
                Type p = m.GetParameters()[0].ParameterType;
                if (template != null && p == template)
                {
                    takesTemplate = true;
                    return m;
                }
                if (p == typeof(ulong))
                {
                    return m;
                }
            }
            return null;
        }

        private static bool IsInteger(Type t) =>
            t == typeof(int) || t == typeof(uint) || t == typeof(long) || t == typeof(ulong) || t == typeof(short) || t == typeof(ushort);

        private static void LogCandidates(Type system)
        {
            if (system == null)
            {
                return;
            }
            var lines = AccessTools.GetDeclaredMethods(system)
                .Where(m => m.GetParameters().Length == 1 && (m.ReturnType == typeof(bool) || IsInteger(m.ReturnType)))
                .Select(Sig)
                .OrderBy(s => s, StringComparer.Ordinal)
                .ToList();
            Plugin.Log($"{system.Name} candidates: {string.Join(", ", lines)}");
        }

        internal static string Sig(MethodInfo m) =>
            $"{m.DeclaringType?.Name}.{m.Name}({string.Join(", ", m.GetParameters().Select(p => p.ParameterType.Name))}) -> {m.ReturnType.Name}";

        /// <summary>A system (ResearchSystem, ExplorationSystem), its templates and the check whether one is done.</summary>
        private sealed class Source
        {
            private readonly Type systemType;
            private readonly Type templateType;
            private readonly MemberInfo singleton;
            private readonly MethodInfo check;
            private readonly bool checkTakesTemplate;
            private List<object> templates;
            private int emptyReads;

            private Source(Type systemType, Type templateType, MemberInfo singleton, MethodInfo check, bool checkTakesTemplate)
            {
                this.systemType = systemType;
                this.templateType = templateType;
                this.singleton = singleton;
                this.check = check;
                this.checkTakesTemplate = checkTakesTemplate;
            }

            public string Describe() => $"{Sig(check)} via {systemType.Name}.{singleton?.Name ?? "(static)"}";

            public static Source Find(Type system, Type template, string[] preferred, string[] words)
            {
                if (system == null || template == null)
                {
                    return null;
                }
                MemberInfo singleton = FindSingleton(system);
                var methods = AccessTools.GetDeclaredMethods(system)
                    .Where(m => m.ReturnType == typeof(bool) && !m.IsGenericMethod && m.GetParameters().Length == 1)
                    .Where(m => (singleton != null || m.IsStatic))
                    .ToList();
                foreach (bool wantTemplate in new[] { true, false })
                {
                    Type param = wantTemplate ? template : typeof(ulong);
                    foreach (string name in preferred)
                    {
                        MethodInfo m = methods.FirstOrDefault(x => x.Name == name && x.GetParameters()[0].ParameterType == param);
                        if (m != null)
                        {
                            return new Source(system, template, singleton, m, wantTemplate);
                        }
                    }
                }
                foreach (bool wantTemplate in new[] { true, false })
                {
                    Type param = wantTemplate ? template : typeof(ulong);
                    MethodInfo m = methods
                        .Where(x => x.GetParameters()[0].ParameterType == param)
                        .Where(x => x.Name.StartsWith("is", StringComparison.OrdinalIgnoreCase) || x.Name.StartsWith("has", StringComparison.OrdinalIgnoreCase))
                        .Where(x => words.Any(w => x.Name.ToLowerInvariant().Contains(w)))
                        .Where(x => !Excluded.Any(w => x.Name.ToLowerInvariant().Contains(w)))
                        .OrderBy(x => x.Name.Length)
                        .FirstOrDefault();
                    if (m != null)
                    {
                        return new Source(system, template, singleton, m, wantTemplate);
                    }
                }
                return null;
            }

            private static MemberInfo FindSingleton(Type system)
            {
                const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static;
                foreach (string name in new[] { "singleton", "Singleton", "instance", "Instance", "_singleton", "s_singleton" })
                {
                    FieldInfo f = system.GetField(name, flags);
                    if (f != null && system.IsAssignableFrom(f.FieldType))
                    {
                        return f;
                    }
                    PropertyInfo p = system.GetProperty(name, flags);
                    if (p != null && system.IsAssignableFrom(p.PropertyType) && p.GetIndexParameters().Length == 0)
                    {
                        return p;
                    }
                }
                return system.GetFields(flags).FirstOrDefault(f => f.FieldType == system);
            }

            public object System()
            {
                if (check.IsStatic)
                {
                    return this;
                }
                try
                {
                    return singleton is FieldInfo f ? f.GetValue(null) : (singleton as PropertyInfo)?.GetValue(null);
                }
                catch (Exception)
                {
                    return null;
                }
            }

            public IEnumerable<object> Templates()
            {
                if (templates == null || templates.Count == 0)
                {
                    templates = Template.All(templateType);
                }
                return templates;
            }

            /// <summary>Identifiers of the finished templates; null when the check failed (the game is not ready).</summary>
            public List<string> Done(object system)
            {
                var done = new List<string>();
                int checkedCount = 0;
                foreach (object t in Templates())
                {
                    object arg = checkTakesTemplate ? t : Template.Id(t);
                    if (arg == null)
                    {
                        continue;
                    }
                    try
                    {
                        if ((bool)check.Invoke(check.IsStatic ? null : system, new[] { arg }))
                        {
                            string id = Template.Identifier(t);
                            if (id != null)
                            {
                                done.Add(id);
                            }
                        }
                        checkedCount++;
                    }
                    catch (Exception e)
                    {
                        Plugin.Warn($"{Sig(check)} failed for {Template.Identifier(t)}: {e.InnerException?.Message ?? e.Message}");
                        return null;
                    }
                }
                if (checkedCount == 0)
                {
                    // Templates not loaded yet; after many tries the list is read again from scratch.
                    if (++emptyReads % 10 == 0)
                    {
                        templates = null;
                    }
                    return null;
                }
                return done;
            }
        }
    }

    /// <summary>Fields of game templates (C3.FoundryTemplate) by reflection.</summary>
    internal static class Template
    {
        private static readonly Dictionary<(Type, string), MemberInfo> Members = new Dictionary<(Type, string), MemberInfo>();

        public static object Get(object template, string name)
        {
            if (template == null)
            {
                return null;
            }
            Type type = template.GetType();
            if (!Members.TryGetValue((type, name), out MemberInfo member))
            {
                member = (MemberInfo)AccessTools.Field(type, name) ?? AccessTools.Property(type, name);
                Members[(type, name)] = member;
            }
            try
            {
                return member is FieldInfo f ? f.GetValue(template) : (member as PropertyInfo)?.GetValue(template);
            }
            catch (Exception)
            {
                return null;
            }
        }

        public static string Identifier(object template) => Get(template, "identifier") as string;

        public static object Id(object template)
        {
            object id = Get(template, "id");
            return id is ulong ? id : null;
        }

        /// <summary>All loaded templates of a type: Unity objects first, then the template manager's lists.</summary>
        public static List<object> All(Type type)
        {
            var result = new List<object>();
            if (typeof(UnityEngine.Object).IsAssignableFrom(type))
            {
                result.AddRange(Resources.FindObjectsOfTypeAll(type).Cast<object>());
            }
            if (result.Count == 0)
            {
                result.AddRange(FromManager(type));
            }
            // Only templates with an identifier; each identifier once.
            return result.Where(t => Identifier(t) != null).GroupBy(Identifier, StringComparer.Ordinal).Select(g => g.First()).ToList();
        }

        private static IEnumerable<object> FromManager(Type type)
        {
            Type manager = AccessTools.TypeByName("ItemTemplateManager");
            if (manager == null)
            {
                yield break;
            }
            foreach (MethodInfo m in AccessTools.GetDeclaredMethods(manager))
            {
                // Only getters (getAll…), never anything that could build or change the lists.
                if (!m.Name.StartsWith("get", StringComparison.Ordinal))
                {
                    continue;
                }
                if (!m.IsStatic || m.GetParameters().Length != 0 || m.IsGenericMethod || !m.ReturnType.IsGenericType)
                {
                    continue;
                }
                if (!m.ReturnType.GetGenericArguments().Contains(type))
                {
                    continue;
                }
                object value;
                try
                {
                    value = m.Invoke(null, null);
                }
                catch (Exception)
                {
                    continue;
                }
                if (value is IDictionary dict)
                {
                    foreach (object v in dict.Values)
                    {
                        yield return v;
                    }
                }
                else if (value is IEnumerable list)
                {
                    foreach (object v in list)
                    {
                        yield return v;
                    }
                }
                yield break;
            }
        }
    }

    /// <summary>
    /// Name of the loaded world (save), found by reflection like the research API, so a mod code is used only for the
    /// world it was entered in. Null when the game does not show it.
    /// </summary>
    internal static class World
    {
        private static MemberInfo member;
        private static bool searched;

        public static string Current()
        {
            if (!searched)
            {
                searched = true;
                member = Find();
                Plugin.Log("world name: " + (member != null ? $"{member.DeclaringType?.Name}.{member.Name}" : "not found"));
            }
            try
            {
                object v = member is FieldInfo f ? f.GetValue(null) : (member as PropertyInfo)?.GetValue(null);
                string s = v as string;
                return string.IsNullOrWhiteSpace(s) ? null : s.Trim();
            }
            catch (Exception)
            {
                return null;
            }
        }

        private static MemberInfo Find()
        {
            const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static;
            var found = new List<MemberInfo>();
            foreach (string typeName in new[] { "GameRoot", "GlobalStateManager", "SaveManager", "WorldManager" })
            {
                Type t = AccessTools.TypeByName(typeName);
                if (t == null)
                {
                    continue;
                }
                found.AddRange(t.GetFields(flags).Where(f => f.FieldType == typeof(string)));
                found.AddRange(t.GetProperties(flags).Where(p => p.PropertyType == typeof(string) && p.GetIndexParameters().Length == 0 && p.GetGetMethod(true) != null));
            }
            Plugin.Log("world name candidates: " + string.Join(", ", found.Select(m => $"{m.DeclaringType?.Name}.{m.Name}")));
            string[] preferred = { "worldname", "currentworldname", "savegamename", "currentsavegamename", "savename", "worldfilename", "savegamefilename" };
            foreach (string name in preferred)
            {
                MemberInfo m = found.FirstOrDefault(x => x.Name.ToLowerInvariant().TrimStart('_') == name);
                if (m != null)
                {
                    return m;
                }
            }
            return found.FirstOrDefault(x =>
            {
                string n = x.Name.ToLowerInvariant();
                return (n.Contains("world") || n.Contains("savegame")) && n.Contains("name") && !n.Contains("default") && !n.Contains("path");
            });
        }
    }

    internal static class GameVersion
    {
        private static string cached;

        /// <summary>Version from the game folder's version.txt, e.g. 0.6.0.29665.</summary>
        public static string Get()
        {
            if (cached != null)
            {
                return cached;
            }
            try
            {
                string file = Path.Combine(Application.dataPath, "..", "version.txt");
                cached = File.Exists(file) ? File.ReadAllText(file).Trim() : Application.version;
            }
            catch (Exception)
            {
                cached = Application.version;
            }
            return cached;
        }
    }
}

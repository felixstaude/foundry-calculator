using System;
using System.Collections.Generic;
using System.Reflection;
using HarmonyLib;
using UnityEngine;

namespace BetterFlashlight
{
    /// <summary>
    /// Makes every character's head lamp stronger once the research <see cref="ResearchIdentifier"/> is finished.
    /// Only the beam (spotLight) changes: range, cone angle and brightness. Colour, shadows and the fill light stay vanilla.
    ///
    /// Game code (Main.dll, Update 5):
    ///   HeadLamp (MonoBehaviour) has two lights: spotLight (the beam) and fillLight (soft light around the player).
    ///   HeadLamp.setHeadLamp(bool) only toggles both lights; the light values come from the character prefab.
    ///   RenderCharacter.headLamp holds the lamp of each rendered character, the client's own and other players'.
    ///   Research is shared by the whole world: ResearchSystem.isFinished(template, 1).
    ///
    /// Hook: postfix on HeadLamp.Update, which runs every frame for every lamp, on or off. The research is checked
    /// at most once per <see cref="CheckIntervalSeconds"/>; each lamp remembers its original values, so a new lamp
    /// (respawn, new world) is boosted again and a world without the research gets the vanilla values back.
    /// </summary>
    [HarmonyPatch(typeof(HeadLamp), nameof(HeadLamp.Update))]
    internal static class HeadLampPatch
    {
        // ---- tuning -------------------------------------------------------------------------------------------
        public const string ResearchIdentifier = "bflash_better_flashlight";
        public const float SpotRangeFactor = 2.5f;      // how far the beam reaches
        public const float SpotAngleFactor = 1.6f;      // how wide the cone is
        public const float SpotAngleMax = 120f;         // degrees, upper limit for the cone
        public const float SpotIntensityFactor = 1.25f; // how bright the beam is (a little)
        public const float CheckIntervalSeconds = 1f;
        // --------------------------------------------------------------------------------------------------------

        private sealed class Original
        {
            public float range, spotAngle, innerSpotAngle, intensity;
        }

        private sealed class LampState
        {
            public Original spot;
            public bool boosted;
        }

        private static readonly Dictionary<int, LampState> lamps = new Dictionary<int, LampState>();
        private static readonly FieldInfo singletonField = AccessTools.Field(typeof(ResearchSystem), "singleton");

        private static float nextCheck = -1f;
        private static bool researched;
        private static ResearchTemplate template;
        private static bool failed;

        private static void Postfix(HeadLamp __instance)
        {
            if (failed)
            {
                return;
            }
            try
            {
                float now = Time.unscaledTime;
                if (now >= nextCheck)
                {
                    nextCheck = now + CheckIntervalSeconds;
                    bool was = researched;
                    researched = IsResearched();
                    if (researched != was)
                    {
                        Log.Info(researched ? "research finished, flashlights boosted" : "research not finished, vanilla flashlights");
                    }
                    if (lamps.Count > 64)
                    {
                        lamps.Clear(); // lamps of characters that are gone; live lamps register again below
                    }
                }
                Apply(__instance, researched);
            }
            catch (Exception e)
            {
                failed = true;
                Log.Error("disabled after error: " + e);
            }
        }

        private static bool IsResearched()
        {
            // ResearchSystem.isFinished logs a warning before a world is loaded, so look at the singleton first.
            if (singletonField == null || singletonField.GetValue(null) == null)
            {
                template = null;
                return false;
            }
            if (template == null)
            {
                template = ItemTemplateManager.getResearchTemplateById(ResearchIdentifier);
                if (template == null)
                {
                    return false;
                }
            }
            return ResearchSystem.isFinished(template, 1);
        }

        private static void Apply(HeadLamp lamp, bool boost)
        {
            int key = lamp.GetInstanceID();
            if (!lamps.TryGetValue(key, out LampState state))
            {
                state = new LampState { spot = Remember(lamp.spotLight) };
                lamps[key] = state;
            }
            if (state.boosted == boost)
            {
                return;
            }
            state.boosted = boost;
            if (lamp.spotLight != null && state.spot != null)
            {
                Light l = lamp.spotLight;
                Original o = state.spot;
                if (boost)
                {
                    l.range = o.range * SpotRangeFactor;
                    l.intensity = o.intensity * SpotIntensityFactor;
                    if (l.type == LightType.Spot)
                    {
                        float angle = Mathf.Min(Mathf.Max(o.spotAngle * SpotAngleFactor, o.spotAngle), SpotAngleMax);
                        l.spotAngle = angle;
                        l.innerSpotAngle = Mathf.Min(o.innerSpotAngle * (angle / Mathf.Max(o.spotAngle, 0.01f)), angle);
                    }
                }
                else
                {
                    Restore(l, o);
                }
            }
        }

        private static Original Remember(Light l)
        {
            if (l == null)
            {
                return null;
            }
            return new Original { range = l.range, spotAngle = l.spotAngle, innerSpotAngle = l.innerSpotAngle, intensity = l.intensity };
        }

        private static void Restore(Light l, Original o)
        {
            l.range = o.range;
            l.intensity = o.intensity;
            if (l.type == LightType.Spot)
            {
                l.spotAngle = o.spotAngle;
                l.innerSpotAngle = o.innerSpotAngle;
            }
        }
    }

    internal static class Log
    {
        private const string Prefix = "[BetterFlashlight] ";

        public static void Info(string message) => Debug.Log(Prefix + message);

        public static void Error(string message) => Debug.LogError(Prefix + message);
    }
}

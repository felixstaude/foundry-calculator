// Stand-ins with the names and signatures of the FOUNDRY types the mod uses (Main.dll, game 0.6.0.29665). The mod
// DLL that goes into the game is built against the real Main.dll (build.sh); these only let CI check that it compiles.
using System.Collections.Generic;
using TMPro;
using UnityEngine;
using UnityEngine.Events;
using UnityEngine.UI;

public class Waypoint
{
    public ulong id;
    public Vector3Int waypointPosition;
    public string description = "";
    public Color waypointMarkerColor;
    public ulong ownerCharacterHash;
}

public enum WaypointScope { Personal, Shared }

public class UIText : MonoBehaviour
{
    public TextMeshProUGUI tmp;
    public void setText(string text) { }
    public void setTextColor(Color color) { }
}

public class UIRaycastTooltip : MonoBehaviour
{
    public string tooltipText = "";
    public void setTooltipText(string tooltipText) { }
}

public class UIClickable : MonoBehaviour { }

public class UIButton : UIClickable
{
    public Button button;
    public TextMeshProUGUI tmp_text;
    public bool useStaticPOT;
}

public class UIInputField : MonoBehaviour
{
    public TMP_InputField tmp_inputField;
    public TextMeshProUGUI tmp_placeholder;
    public UnityEvent returnEvent;
}

public class WaypointEntry : MonoBehaviour
{
    public UIText uiText_position;
    public UIText uiText_description;
    public Image uiImage_hideShowIcon;
    public UIRaycastTooltip uiRaycastTooltip_delete;
    public UIRaycastTooltip uiRaycastTooltip_edit;
    public UIRaycastTooltip uiRaycastTooltip_toggleVisibility;
    public Image uiImage_color;
    public Image uiImage_sharedIcon;
    public Image uiImage_nonSharedIcon;
    public ulong waypointId;
    public void setData(Waypoint wp) { }
}

public class WaypointFrame : MonoBehaviour
{
    public GameObject container_waypoints;
}

public abstract class UIFrame : MonoBehaviour { }

public class WaypointEditFrame : UIFrame
{
    public UIInputField uiInput_editDescription;
}

public class WaypointFrameManager : MonoBehaviour
{
    public WaypointFrame mainFrame;
    public WaypointEditFrame inputFrame;
    public static WaypointFrame getWaypointFrame() => null;
    public static bool isActive() => false;
    public static void refreshWaypointAfterUpdate(Waypoint wp) { }
}

public class MapFrame : UIFrame
{
    public static bool isActive() => false;
}

public class Character
{
    public ulong usernameHash;
    public bool isWaypointVisibleAtHud(ulong waypointId) => true;

    public class ToggleWaypointVisibility : GameRoot.LockstepEvent
    {
        public ToggleWaypointVisibility(ulong characterHash, ulong waypointId, bool newState) { }
    }
}

public class GameRoot
{
    public class LockstepEvent { }
    public static Character getClientCharacter() => null;
    public static void addLockstepEvent(LockstepEvent e) { }
    public static string getWorldName() => "";
    public static int getWorldIdentifier() => 0;
    public static string getPlaythroughId() => "";
}

public sealed class SharedWaypointSystem
{
    public static SharedWaypointSystem Get() => null;
    public static WaypointScope getWaypointScope(Waypoint waypoint) => WaypointScope.Personal;
    public Dictionary<ulong, Waypoint> getWaypointDict() => null;
    public Waypoint getWaypointById(ulong id) => null;
    public bool canClientSeeWaypoint(Waypoint waypoint) => true;
}

public class ResourceLinker : MonoBehaviour
{
    public Sprite sprite_waypointMarker;
    public Sprite sprite_waypointArrow;
    public Sprite sprite_waypointShow;
    public Sprite sprite_waypointHide;
}

public class ResourceDB
{
    public static ResourceLinker resourceLinker;
    public static GameObject ui_waypointEntry;
}

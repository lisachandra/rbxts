import { ReplicatedStorage, SoundService } from "@rbxts/services";

_G.__TEST__ = true;

const sound = new Instance("Sound");
sound.Name = "FixtureSound";
sound.SetAttribute("id", 11);
sound.Parent = SoundService;

const soundGroup = new Instance("SoundGroup");
soundGroup.Name = "FixtureSoundGroup";
soundGroup.SetAttribute("id", 22);
soundGroup.Parent = SoundService;

const animation = new Instance("Animation");
animation.Name = "FixtureAnimation";
animation.SetAttribute("id", 33);
animation.Parent = ReplicatedStorage.Animations;

export {};
